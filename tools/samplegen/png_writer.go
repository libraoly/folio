package main

import (
	"bufio"
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"encoding/xml"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
)

var pngSignature = []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'}

// PNGChunk represents an arbitrary ancillary PNG chunk inserted right after IHDR.
type PNGChunk struct {
	Type [4]byte
	Data []byte
}

// XMPMetadata holds shooting/camera fields serialized into a PNG iTXt XMP packet
// matching the paths inspected by Folio's ImageIO XMP fallback reader.
type XMPMetadata struct {
	Make             string
	Model            string
	LensModel        string
	DateTimeOriginal string
	BodySerial       string
	LensSerial       string
}

// MakeICCPChunk builds a PNG iCCP chunk from an uncompressed ICC profile payload.
func MakeICCPChunk(profileName string, iccBytes []byte) (PNGChunk, error) {
	if profileName == "" {
		profileName = "ICC Profile"
	}
	if len(profileName) > 79 {
		profileName = profileName[:79]
	}
	var compressed bytes.Buffer
	zw := zlib.NewWriter(&compressed)
	if _, err := zw.Write(iccBytes); err != nil {
		return PNGChunk{}, fmt.Errorf("compress ICC profile: %w", err)
	}
	if err := zw.Close(); err != nil {
		return PNGChunk{}, fmt.Errorf("finalize ICC zlib: %w", err)
	}

	var data bytes.Buffer
	data.WriteString(profileName)
	data.WriteByte(0) // null separator
	data.WriteByte(0) // compression method 0 (deflate)
	data.Write(compressed.Bytes())

	return PNGChunk{
		Type: [4]byte{'i', 'C', 'C', 'P'},
		Data: data.Bytes(),
	}, nil
}

// MakeEXIfChunk builds a PNG eXIf chunk from raw TIFF/EXIF bytes (without APP1 header).
func MakeEXIfChunk(exifTIFF []byte) PNGChunk {
	copied := make([]byte, len(exifTIFF))
	copy(copied, exifTIFF)
	return PNGChunk{
		Type: [4]byte{'e', 'X', 'I', 'f'},
		Data: copied,
	}
}

// MakeXMPITXtChunk builds an uncompressed UTF-8 iTXt chunk containing an Adobe XMP packet.
func MakeXMPITXtChunk(xmpXML string) PNGChunk {
	var data bytes.Buffer
	data.WriteString("XML:com.adobe.xmp")
	data.WriteByte(0) // keyword null separator
	data.WriteByte(0) // compression flag = 0 (uncompressed)
	data.WriteByte(0) // compression method = 0
	data.WriteByte(0) // empty language tag + null
	data.WriteByte(0) // empty translated keyword + null
	data.WriteString(xmpXML)
	return PNGChunk{
		Type: [4]byte{'i', 'T', 'X', 't'},
		Data: data.Bytes(),
	}
}

// BuildXMPPacket builds an XMP RDF packet matching the XMP keys parsed by ImageIO.
func BuildXMPPacket(m XMPMetadata) string {
	var buf bytes.Buffer
	buf.WriteString(`<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>`)
	buf.WriteString(`<x:xmpmeta xmlns:x="adobe:ns:meta/">`)
	buf.WriteString(`<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">`)
	buf.WriteString(`<rdf:Description rdf:about="" `)
	buf.WriteString(`xmlns:tiff="http://ns.adobe.com/tiff/1.0/" `)
	buf.WriteString(`xmlns:exif="http://ns.adobe.com/exif/1.0/" `)
	buf.WriteString(`xmlns:exifEX="http://cipa.jp/exif/1.0/" `)
	buf.WriteString(`xmlns:aux="http://ns.adobe.com/exif/1.0/aux/">`)

	writeXMPElem(&buf, "tiff:Make", m.Make)
	writeXMPElem(&buf, "tiff:Model", m.Model)
	writeXMPElem(&buf, "exifEX:LensModel", m.LensModel)
	writeXMPElem(&buf, "exif:DateTimeOriginal", m.DateTimeOriginal)
	writeXMPElem(&buf, "exifEX:BodySerialNumber", m.BodySerial)
	writeXMPElem(&buf, "exifEX:LensSerialNumber", m.LensSerial)

	buf.WriteString(`</rdf:Description></rdf:RDF></x:xmpmeta>`)
	buf.WriteString(`<?xpacket end="w"?>`)
	return buf.String()
}

func writeXMPElem(buf *bytes.Buffer, tag, value string) {
	if value == "" {
		return
	}
	buf.WriteByte('<')
	buf.WriteString(tag)
	buf.WriteByte('>')
	_ = xml.EscapeText(buf, []byte(value))
	buf.WriteString("</")
	buf.WriteString(tag)
	buf.WriteByte('>')
}

// Encode16BitRGBPNG encodes an opaque 16-bit-per-channel RGB PNG (bitDepth=16, colorType=2)
// with optional ancillary chunks placed immediately after IHDR.
func Encode16BitRGBPNG(
	w io.Writer,
	width, height int,
	pixelFn func(x, y int) (r, g, b uint16),
	extraChunks []PNGChunk,
) error {
	if width <= 0 || height <= 0 {
		return fmt.Errorf("invalid PNG dimensions %dx%d", width, height)
	}
	if pixelFn == nil {
		return errors.New("pixelFn must not be nil")
	}

	bw := bufio.NewWriterSize(w, 256*1024)
	if _, err := bw.Write(pngSignature); err != nil {
		return err
	}

	var ihdr [13]byte
	binary.BigEndian.PutUint32(ihdr[0:4], uint32(width))  // #nosec G115 -- positive width validated above.
	binary.BigEndian.PutUint32(ihdr[4:8], uint32(height)) // #nosec G115 -- positive height validated above.
	ihdr[8] = 16                                        // bit depth: 16-bit per channel
	ihdr[9] = 2                                         // color type: truecolor RGB
	ihdr[10] = 0                                        // compression
	ihdr[11] = 0                                        // filter
	ihdr[12] = 0                                        // interlace: none

	if err := writePNGChunk(bw, [4]byte{'I', 'H', 'D', 'R'}, ihdr[:]); err != nil {
		return err
	}
	for _, c := range extraChunks {
		if err := writePNGChunk(bw, c.Type, c.Data); err != nil {
			return err
		}
	}

	// Stream compressed scanlines through a chunked IDAT writer (512 KiB chunks).
	idatW := newIDATChunkWriter(bw, 512*1024)
	zw, err := zlib.NewWriterLevel(idatW, zlib.BestSpeed)
	if err != nil {
		return fmt.Errorf("init zlib writer: %w", err)
	}

	rowLen := 1 + width*6
	row := make([]byte, rowLen)
	row[0] = 0 // filter None
	for y := 0; y < height; y++ {
		off := 1
		for x := 0; x < width; x++ {
			r, g, b := pixelFn(x, y)
			binary.BigEndian.PutUint16(row[off:off+2], r)
			binary.BigEndian.PutUint16(row[off+2:off+4], g)
			binary.BigEndian.PutUint16(row[off+4:off+6], b)
			off += 6
		}
		if _, err := zw.Write(row); err != nil {
			return fmt.Errorf("write PNG scanline %d: %w", y, err)
		}
	}
	if err := zw.Close(); err != nil {
		return fmt.Errorf("close PNG zlib writer: %w", err)
	}
	if err := idatW.Flush(); err != nil {
		return err
	}
	if err := writePNGChunk(bw, [4]byte{'I', 'E', 'N', 'D'}, nil); err != nil {
		return err
	}
	return bw.Flush()
}

// InjectPNGChunks inserts extra chunks right after IHDR in an existing PNG byte slice.
func InjectPNGChunks(pngBytes []byte, extra []PNGChunk) ([]byte, error) {
	if len(pngBytes) < len(pngSignature)+25 || !bytes.Equal(pngBytes[:len(pngSignature)], pngSignature) {
		return nil, errors.New("invalid PNG signature")
	}
	ihdrOffset := len(pngSignature)
	ihdrLen := binary.BigEndian.Uint32(pngBytes[ihdrOffset : ihdrOffset+4])
	if ihdrLen != 13 || string(pngBytes[ihdrOffset+4:ihdrOffset+8]) != "IHDR" {
		return nil, errors.New("missing or malformed IHDR chunk")
	}
	afterIHDR := ihdrOffset + 12 + int(ihdrLen)
	if afterIHDR > len(pngBytes) {
		return nil, errors.New("truncated IHDR chunk")
	}

	var out bytes.Buffer
	out.Grow(len(pngBytes) + 1024)
	out.Write(pngBytes[:afterIHDR])
	for _, c := range extra {
		if err := writePNGChunk(&out, c.Type, c.Data); err != nil {
			return nil, err
		}
	}
	out.Write(pngBytes[afterIHDR:])
	return out.Bytes(), nil
}

func writePNGChunk(w io.Writer, chunkType [4]byte, data []byte) error {
	var lenBuf [4]byte
	binary.BigEndian.PutUint32(lenBuf[:], uint32(len(data))) // #nosec G115 -- PNG chunks stay well under 4 GiB.
	if _, err := w.Write(lenBuf[:]); err != nil {
		return err
	}
	if _, err := w.Write(chunkType[:]); err != nil {
		return err
	}
	if len(data) > 0 {
		if _, err := w.Write(data); err != nil {
			return err
		}
	}
	crc := crc32.NewIEEE()
	_, _ = crc.Write(chunkType[:])
	if len(data) > 0 {
		_, _ = crc.Write(data)
	}
	var crcBuf [4]byte
	binary.BigEndian.PutUint32(crcBuf[:], crc.Sum32())
	_, err := w.Write(crcBuf[:])
	return err
}

type idatChunkWriter struct {
	w       io.Writer
	buf     []byte
	maxSize int
}

func newIDATChunkWriter(w io.Writer, maxSize int) *idatChunkWriter {
	return &idatChunkWriter{
		w:       w,
		buf:     make([]byte, 0, maxSize),
		maxSize: maxSize,
	}
}

func (c *idatChunkWriter) Write(p []byte) (int, error) {
	total := len(p)
	for len(p) > 0 {
		space := c.maxSize - len(c.buf)
		if space == 0 {
			if err := c.Flush(); err != nil {
				return 0, err
			}
			space = c.maxSize
		}
		n := len(p)
		if n > space {
			n = space
		}
		c.buf = append(c.buf, p[:n]...)
		p = p[n:]
	}
	return total, nil
}

func (c *idatChunkWriter) Flush() error {
	if len(c.buf) == 0 {
		return nil
	}
	if err := writePNGChunk(c.w, [4]byte{'I', 'D', 'A', 'T'}, c.buf); err != nil {
		return err
	}
	c.buf = c.buf[:0]
	return nil
}
