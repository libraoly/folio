package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"sort"
)

const (
	tiffTypeByte      uint16 = 1
	tiffTypeASCII     uint16 = 2
	tiffTypeShort     uint16 = 3
	tiffTypeLong      uint16 = 4
	tiffTypeRational  uint16 = 5
	tiffTypeSRational uint16 = 10
)

// ExifData holds normalized shooting, camera, orientation, and GPS metadata
// written into little-endian TIFF/EXIF blocks for JPEG APP1 and PNG eXIf chunks.
type ExifData struct {
	Make               string
	Model              string
	DateTime           string
	Orientation        uint16
	ExposureNum        uint32
	ExposureDen        uint32
	FNumberNum         uint32
	FNumberDen         uint32
	ISO                uint16
	DateTimeOriginal   string
	OffsetTimeOriginal string
	HasExposureBias    bool
	ExposureBiasNum    int32
	ExposureBiasDen    int32
	FocalLengthNum     uint32
	FocalLengthDen     uint32
	FocalLength35mm    uint16
	BodySerial         string
	LensModel          string
	LensSerial         string
	HasGPS             bool
	GPSLat             float64
	GPSLon             float64
	HasGPSAlt          bool
	GPSAlt             float64
}

type ifdEntry struct {
	tag     uint16
	typ     uint16
	count   uint32
	payload []byte
}

// BuildExifTIFF serializes d as a little-endian EXIF 2.32 TIFF payload.
func BuildExifTIFF(d ExifData) ([]byte, error) {
	if d.Orientation == 0 {
		d.Orientation = 1
	}
	if d.Orientation > 8 {
		return nil, fmt.Errorf("invalid orientation %d", d.Orientation)
	}

	var exifEntries []ifdEntry
	if d.ExposureNum > 0 && d.ExposureDen > 0 {
		exifEntries = append(exifEntries, rationalEntry(0x829A, d.ExposureNum, d.ExposureDen))
	}
	if d.FNumberNum > 0 && d.FNumberDen > 0 {
		exifEntries = append(exifEntries, rationalEntry(0x829D, d.FNumberNum, d.FNumberDen))
	}
	if d.ISO > 0 {
		exifEntries = append(exifEntries, shortEntry(0x8827, d.ISO))
	}
	if d.DateTimeOriginal != "" {
		exifEntries = append(exifEntries, asciiEntry(0x9003, d.DateTimeOriginal))
	}
	if d.OffsetTimeOriginal != "" {
		exifEntries = append(exifEntries, asciiEntry(0x9011, d.OffsetTimeOriginal))
	}
	if d.HasExposureBias && d.ExposureBiasDen != 0 {
		exifEntries = append(exifEntries, srationalEntry(0x9204, d.ExposureBiasNum, d.ExposureBiasDen))
	}
	if d.FocalLengthNum > 0 && d.FocalLengthDen > 0 {
		exifEntries = append(exifEntries, rationalEntry(0x920A, d.FocalLengthNum, d.FocalLengthDen))
	}
	if d.FocalLength35mm > 0 {
		exifEntries = append(exifEntries, shortEntry(0xA405, d.FocalLength35mm))
	}
	if d.BodySerial != "" {
		exifEntries = append(exifEntries, asciiEntry(0xA431, d.BodySerial))
	}
	if d.LensModel != "" {
		exifEntries = append(exifEntries, asciiEntry(0xA434, d.LensModel))
	}
	if d.LensSerial != "" {
		exifEntries = append(exifEntries, asciiEntry(0xA435, d.LensSerial))
	}

	var gpsEntries []ifdEntry
	if d.HasGPS {
		latRef := "N"
		if d.GPSLat < 0 {
			latRef = "S"
		}
		lonRef := "E"
		if d.GPSLon < 0 {
			lonRef = "W"
		}
		gpsEntries = append(gpsEntries,
			asciiEntry(0x0001, latRef),
			dmsEntry(0x0002, math.Abs(d.GPSLat)),
			asciiEntry(0x0003, lonRef),
			dmsEntry(0x0004, math.Abs(d.GPSLon)),
		)
		if d.HasGPSAlt {
			altRef := byte(0)
			if d.GPSAlt < 0 {
				altRef = 1
			}
			altAbs := uint32(math.Round(math.Abs(d.GPSAlt) * 100))
			gpsEntries = append(gpsEntries,
				ifdEntry{tag: 0x0005, typ: tiffTypeByte, count: 1, payload: []byte{altRef}},
				rationalEntry(0x0006, altAbs, 100),
			)
		}
	}

	var ifd0Entries []ifdEntry
	if d.Make != "" {
		ifd0Entries = append(ifd0Entries, asciiEntry(0x010F, d.Make))
	}
	if d.Model != "" {
		ifd0Entries = append(ifd0Entries, asciiEntry(0x0110, d.Model))
	}
	ifd0Entries = append(ifd0Entries, shortEntry(0x0112, d.Orientation))
	if d.DateTime != "" {
		ifd0Entries = append(ifd0Entries, asciiEntry(0x0132, d.DateTime))
	}

	// Reserve pointer entries in IFD0 and patch offsets after layout sizes are known.
	hasExif := len(exifEntries) > 0
	hasGPS := len(gpsEntries) > 0
	if hasExif {
		ifd0Entries = append(ifd0Entries, longEntry(0x8769, 0))
	}
	if hasGPS {
		ifd0Entries = append(ifd0Entries, longEntry(0x8825, 0))
	}

	sortIFD(ifd0Entries)
	sortIFD(exifEntries)
	sortIFD(gpsEntries)

	const tiffHeaderSize = 8
	ifd0Layout := planIFD(tiffHeaderSize, ifd0Entries)
	cursor := ifd0Layout.endOffset

	var exifLayout, gpsLayout ifdLayout
	if hasExif {
		exifLayout = planIFD(cursor, exifEntries)
		cursor = exifLayout.endOffset
	}
	if hasGPS {
		gpsLayout = planIFD(cursor, gpsEntries)
		cursor = gpsLayout.endOffset
	}

	for i := range ifd0Entries {
		switch ifd0Entries[i].tag {
		case 0x8769:
			binary.LittleEndian.PutUint32(ifd0Entries[i].payload, exifLayout.startOffset)
		case 0x8825:
			binary.LittleEndian.PutUint32(ifd0Entries[i].payload, gpsLayout.startOffset)
		}
	}

	buf := make([]byte, cursor)
	buf[0] = 'I'
	buf[1] = 'I'
	binary.LittleEndian.PutUint16(buf[2:4], 42)
	binary.LittleEndian.PutUint32(buf[4:8], tiffHeaderSize)

	writeIFD(buf, ifd0Layout, ifd0Entries)
	if hasExif {
		writeIFD(buf, exifLayout, exifEntries)
	}
	if hasGPS {
		writeIFD(buf, gpsLayout, gpsEntries)
	}

	return buf, nil
}

// InjectJPEGSegments inserts EXIF APP1 and/or ICC APP2 marker segments right after the JPEG SOI.
func InjectJPEGSegments(jpegData []byte, exifTIFF []byte, iccProfile []byte) ([]byte, error) {
	if len(jpegData) < 2 || jpegData[0] != 0xFF || jpegData[1] != 0xD8 {
		return nil, errors.New("invalid JPEG SOI header")
	}

	var out bytes.Buffer
	out.Grow(len(jpegData) + len(exifTIFF) + len(iccProfile) + 64)
	out.Write(jpegData[:2])

	if len(exifTIFF) > 0 {
		payloadLen := 6 + len(exifTIFF)
		if payloadLen+2 > 65535 {
			return nil, fmt.Errorf("EXIF payload too large (%d bytes)", len(exifTIFF))
		}
		var hdr [4]byte
		hdr[0] = 0xFF
		hdr[1] = 0xE1
		binary.BigEndian.PutUint16(hdr[2:4], uint16(payloadLen+2)) // #nosec G115 -- checked <= 65535 above.
		out.Write(hdr[:])
		out.WriteString("Exif\x00\x00")
		out.Write(exifTIFF)
	}

	if len(iccProfile) > 0 {
		const maxChunkData = 65519 // 65535 - 2(len) - 12("ICC_PROFILE\0") - 2(seq,total)
		totalChunks := (len(iccProfile) + maxChunkData - 1) / maxChunkData
		if totalChunks > 255 {
			return nil, fmt.Errorf("ICC profile too large (%d chunks)", totalChunks)
		}
		for idx := 0; idx < totalChunks; idx++ {
			start := idx * maxChunkData
			end := start + maxChunkData
			if end > len(iccProfile) {
				end = len(iccProfile)
			}
			chunk := iccProfile[start:end]
			segLen := 2 + 12 + 2 + len(chunk)
			var hdr [4]byte
			hdr[0] = 0xFF
			hdr[1] = 0xE2
			binary.BigEndian.PutUint16(hdr[2:4], uint16(segLen)) // #nosec G115 -- segLen <= 65535.
			out.Write(hdr[:])
			out.WriteString("ICC_PROFILE\x00")
			out.WriteByte(byte(idx + 1))     // #nosec G115 -- totalChunks <= 255.
			out.WriteByte(byte(totalChunks)) // #nosec G115 -- totalChunks <= 255.
			out.Write(chunk)
		}
	}

	out.Write(jpegData[2:])
	return out.Bytes(), nil
}

// HasJPEGExif walks JPEG marker segments before SOS and reports whether an APP1 Exif block exists.
func HasJPEGExif(jpegData []byte) bool {
	if len(jpegData) < 4 || jpegData[0] != 0xFF || jpegData[1] != 0xD8 {
		return false
	}
	pos := 2
	for pos+4 <= len(jpegData) {
		if jpegData[pos] != 0xFF {
			pos++
			continue
		}
		for pos < len(jpegData) && jpegData[pos] == 0xFF {
			pos++
		}
		if pos >= len(jpegData) {
			break
		}
		marker := jpegData[pos]
		pos++
		if marker == 0x00 || (marker >= 0xD0 && marker <= 0xD9) {
			if marker == 0xD9 {
				break
			}
			continue
		}
		if marker == 0xDA { // SOS: start of entropy-coded scan data
			break
		}
		if pos+2 > len(jpegData) {
			break
		}
		segLen := int(binary.BigEndian.Uint16(jpegData[pos : pos+2]))
		if segLen < 2 || pos+segLen > len(jpegData) {
			break
		}
		if marker == 0xE1 && segLen >= 8 && bytes.Equal(jpegData[pos+2:pos+8], []byte("Exif\x00\x00")) {
			return true
		}
		pos += segLen
	}
	return false
}

// InjectJPEGExifIfMissing losslessly inserts an EXIF APP1 segment into jpegData when none exists.
func InjectJPEGExifIfMissing(jpegData []byte, exif ExifData) ([]byte, bool, error) {
	if HasJPEGExif(jpegData) {
		return jpegData, false, nil
	}
	tiff, err := BuildExifTIFF(exif)
	if err != nil {
		return nil, false, err
	}
	out, err := InjectJPEGSegments(jpegData, tiff, nil)
	if err != nil {
		return nil, false, err
	}
	return out, true, nil
}

type ifdLayout struct {
	startOffset uint32
	endOffset   uint32
	dataOffsets []uint32
}

func planIFD(start uint32, entries []ifdEntry) ifdLayout {
	dirSize := uint32(2 + len(entries)*12 + 4) // #nosec G115 -- bounded small IFD entry counts.
	cursor := start + dirSize
	if cursor%2 != 0 {
		cursor++
	}
	offsets := make([]uint32, len(entries))
	for i, e := range entries {
		if len(e.payload) <= 4 {
			continue
		}
		offsets[i] = cursor
		cursor += uint32(len(e.payload)) // #nosec G115 -- small EXIF payload.
		if cursor%2 != 0 {
			cursor++
		}
	}
	return ifdLayout{
		startOffset: start,
		endOffset:   cursor,
		dataOffsets: offsets,
	}
}

func writeIFD(buf []byte, layout ifdLayout, entries []ifdEntry) {
	pos := int(layout.startOffset)
	binary.LittleEndian.PutUint16(buf[pos:pos+2], uint16(len(entries))) // #nosec G115 -- bounded IFD entries.
	pos += 2
	for i, e := range entries {
		binary.LittleEndian.PutUint16(buf[pos:pos+2], e.tag)
		binary.LittleEndian.PutUint16(buf[pos+2:pos+4], e.typ)
		binary.LittleEndian.PutUint32(buf[pos+4:pos+8], e.count)
		if len(e.payload) <= 4 {
			copy(buf[pos+8:pos+12], e.payload)
		} else {
			off := layout.dataOffsets[i]
			binary.LittleEndian.PutUint32(buf[pos+8:pos+12], off)
			copy(buf[off:off+uint32(len(e.payload))], e.payload) // #nosec G115 -- bounded payload length.
		}
		pos += 12
	}
	// Next IFD offset = 0 (no IFD1 thumbnail).
	binary.LittleEndian.PutUint32(buf[pos:pos+4], 0)
}

func sortIFD(entries []ifdEntry) {
	sort.Slice(entries, func(i, j int) bool {
		return entries[i].tag < entries[j].tag
	})
}

func asciiEntry(tag uint16, value string) ifdEntry {
	b := make([]byte, len(value)+1)
	copy(b, value)
	return ifdEntry{
		tag:     tag,
		typ:     tiffTypeASCII,
		count:   uint32(len(b)), // #nosec G115 -- short EXIF strings.
		payload: b,
	}
}

func shortEntry(tag uint16, value uint16) ifdEntry {
	b := make([]byte, 2)
	binary.LittleEndian.PutUint16(b, value)
	return ifdEntry{
		tag:     tag,
		typ:     tiffTypeShort,
		count:   1,
		payload: b,
	}
}

func longEntry(tag uint16, value uint32) ifdEntry {
	b := make([]byte, 4)
	binary.LittleEndian.PutUint32(b, value)
	return ifdEntry{
		tag:     tag,
		typ:     tiffTypeLong,
		count:   1,
		payload: b,
	}
}

func rationalEntry(tag uint16, num, den uint32) ifdEntry {
	b := make([]byte, 8)
	binary.LittleEndian.PutUint32(b[0:4], num)
	binary.LittleEndian.PutUint32(b[4:8], den)
	return ifdEntry{
		tag:     tag,
		typ:     tiffTypeRational,
		count:   1,
		payload: b,
	}
}

func srationalEntry(tag uint16, num, den int32) ifdEntry {
	b := make([]byte, 8)
	binary.LittleEndian.PutUint32(b[0:4], uint32(num)) // #nosec G115 -- two's complement encoding for TIFF SRATIONAL.
	binary.LittleEndian.PutUint32(b[4:8], uint32(den)) // #nosec G115 -- two's complement encoding for TIFF SRATIONAL.
	return ifdEntry{
		tag:     tag,
		typ:     tiffTypeSRational,
		count:   1,
		payload: b,
	}
}

func dmsEntry(tag uint16, absDeg float64) ifdEntry {
	deg := math.Floor(absDeg)
	remMin := (absDeg - deg) * 60.0
	minVal := math.Floor(remMin)
	secScaled := math.Round((remMin - minVal) * 60.0 * 10000.0)
	if secScaled >= 60*10000 {
		secScaled = 0
		minVal++
	}
	if minVal >= 60 {
		minVal = 0
		deg++
	}

	b := make([]byte, 24)
	binary.LittleEndian.PutUint32(b[0:4], uint32(deg))
	binary.LittleEndian.PutUint32(b[4:8], 1)
	binary.LittleEndian.PutUint32(b[8:12], uint32(minVal))
	binary.LittleEndian.PutUint32(b[12:16], 1)
	binary.LittleEndian.PutUint32(b[16:20], uint32(secScaled))
	binary.LittleEndian.PutUint32(b[20:24], 10000)
	return ifdEntry{
		tag:     tag,
		typ:     tiffTypeRational,
		count:   3,
		payload: b,
	}
}
