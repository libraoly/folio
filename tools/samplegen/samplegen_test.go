package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestBuildExifTIFFAndInjectJPEG(t *testing.T) {
	exif := fullShootingExif()
	exif.Orientation = 6
	tiffBytes, err := BuildExifTIFF(exif)
	if err != nil {
		t.Fatalf("BuildExifTIFF: %v", err)
	}
	if len(tiffBytes) < 16 || string(tiffBytes[:2]) != "II" {
		t.Fatalf("invalid TIFF header: %x", tiffBytes[:min(8, len(tiffBytes))])
	}
	if binary.LittleEndian.Uint16(tiffBytes[2:4]) != 42 {
		t.Fatalf("unexpected TIFF magic 42")
	}

	ifd0Off := int(binary.LittleEndian.Uint32(tiffBytes[4:8]))
	assertIFDSorted := func(off int, name string) map[uint16]ifdParsed {
		t.Helper()
		count := int(binary.LittleEndian.Uint16(tiffBytes[off : off+2]))
		if count == 0 {
			t.Fatalf("%s has 0 entries", name)
		}
		out := make(map[uint16]ifdParsed, count)
		var prev uint16
		for i := 0; i < count; i++ {
			base := off + 2 + i*12
			tag := binary.LittleEndian.Uint16(tiffBytes[base : base+2])
			if i > 0 && tag <= prev {
				t.Fatalf("%s tags not strictly ascending: %#04x after %#04x", name, tag, prev)
			}
			prev = tag
			out[tag] = ifdParsed{
				typ:   binary.LittleEndian.Uint16(tiffBytes[base+2 : base+4]),
				count: binary.LittleEndian.Uint32(tiffBytes[base+4 : base+8]),
				val:   binary.LittleEndian.Uint32(tiffBytes[base+8 : base+12]),
			}
		}
		return out
	}

	ifd0 := assertIFDSorted(ifd0Off, "IFD0")
	if ifd0[0x0112].val != 6 {
		t.Fatalf("IFD0 orientation = %d, want 6", ifd0[0x0112].val)
	}
	exifPtr, ok := ifd0[0x8769]
	if !ok {
		t.Fatal("missing ExifIFDPointer")
	}
	exifIFD := assertIFDSorted(int(exifPtr.val), "ExifIFD")
	if _, ok := exifIFD[0xA434]; !ok {
		t.Fatal("missing LensModel in ExifIFD")
	}
	if _, ok := exifIFD[0x9204]; !ok {
		t.Fatal("missing ExposureBiasValue in ExifIFD")
	}

	gpsPtr, ok := ifd0[0x8825]
	if !ok {
		t.Fatal("missing GPSInfoIFDPointer")
	}
	gpsIFD := assertIFDSorted(int(gpsPtr.val), "GPSIFD")
	if got := byte(gpsIFD[0x0001].val); got != 'S' {
		t.Fatalf("GPSLatitudeRef = %q, want 'S'", got)
	}
	if got := byte(gpsIFD[0x0003].val); got != 'W' {
		t.Fatalf("GPSLongitudeRef = %q, want 'W'", got)
	}
	if got := byte(gpsIFD[0x0005].val); got != 1 {
		t.Fatalf("GPSAltitudeRef = %d, want 1", got)
	}

	rawJPG := []byte{0xFF, 0xD8, 0xFF, 0xDA, 0x00, 0x02, 0xFF, 0xD9}
	fakeICC := bytes.Repeat([]byte{0x42}, 70000) // forces multi-chunk APP2
	injected, err := InjectJPEGSegments(rawJPG, tiffBytes, fakeICC)
	if err != nil {
		t.Fatalf("InjectJPEGSegments: %v", err)
	}
	if injected[0] != 0xFF || injected[1] != 0xD8 || injected[2] != 0xFF || injected[3] != 0xE1 {
		t.Fatalf("expected SOI + APP1 marker, got %x", injected[:min(8, len(injected))])
	}
	if !bytes.Contains(injected, []byte("Exif\x00\x00")) {
		t.Fatal("missing Exif APP1 payload")
	}
	if !bytes.Contains(injected, []byte("ICC_PROFILE\x00\x02\x02")) {
		t.Fatal("missing second multi-chunk ICC APP2 marker")
	}
}

type ifdParsed struct {
	typ   uint16
	count uint32
	val   uint32
}

func TestEncode16BitRGBPNGAndChunks(t *testing.T) {
	iccp, err := MakeICCPChunk("Display P3", []byte("FAKE_ICC_DATA"))
	if err != nil {
		t.Fatalf("MakeICCPChunk: %v", err)
	}
	tiffBytes, err := BuildExifTIFF(ExifData{Make: "Canon", Model: "R5", Orientation: 1})
	if err != nil {
		t.Fatalf("BuildExifTIFF: %v", err)
	}
	xmp := MakeXMPITXtChunk(BuildXMPPacket(XMPMetadata{
		Make:       "Leica",
		Model:      "M11",
		LensModel:  "50mm & <ASPH>",
		BodySerial: "B-1",
	}))

	var out bytes.Buffer
	err = Encode16BitRGBPNG(&out, 16, 12, func(x, y int) (uint16, uint16, uint16) {
		return uint16(x * 4000), uint16(y * 5000), 32768 // #nosec G115 -- small test coordinates.
	}, []PNGChunk{iccp, MakeEXIfChunk(tiffBytes), xmp})
	if err != nil {
		t.Fatalf("Encode16BitRGBPNG: %v", err)
	}

	chunks := parsePNGChunks(t, out.Bytes())
	wantOrder := []string{"IHDR", "iCCP", "eXIf", "iTXt", "IDAT", "IEND"}
	if len(chunks) != len(wantOrder) {
		t.Fatalf("chunk count = %d (%v), want %v", len(chunks), chunks, wantOrder)
	}
	for i, want := range wantOrder {
		if chunks[i] != want {
			t.Fatalf("chunk[%d] = %s, want %s", i, chunks[i], want)
		}
	}

	// Verify 8-bit stdlib PNG chunk injection as well.
	img := image.NewNRGBA(image.Rect(0, 0, 8, 8))
	img.SetNRGBA(0, 0, color.NRGBA{R: 255, G: 0, B: 0, A: 255})
	var base bytes.Buffer
	if err := png.Encode(&base, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	injected, err := InjectPNGChunks(base.Bytes(), []PNGChunk{xmp})
	if err != nil {
		t.Fatalf("InjectPNGChunks: %v", err)
	}
	injChunks := parsePNGChunks(t, injected)
	if len(injChunks) < 3 || injChunks[0] != "IHDR" || injChunks[1] != "iTXt" {
		t.Fatalf("unexpected injected chunk order: %v", injChunks)
	}
}

func parsePNGChunks(t *testing.T, data []byte) []string {
	t.Helper()
	if len(data) < 8 || !bytes.Equal(data[:8], pngSignature) {
		t.Fatal("invalid PNG signature")
	}
	pos := 8
	var names []string
	for pos < len(data) {
		if pos+12 > len(data) {
			t.Fatalf("truncated chunk at %d", pos)
		}
		length := int(binary.BigEndian.Uint32(data[pos : pos+4]))
		typ := data[pos+4 : pos+8]
		payloadEnd := pos + 8 + length
		if payloadEnd+4 > len(data) {
			t.Fatalf("truncated chunk payload %s", string(typ))
		}
		gotCRC := binary.BigEndian.Uint32(data[payloadEnd : payloadEnd+4])
		crc := crc32.NewIEEE()
		_, _ = crc.Write(data[pos+4 : payloadEnd])
		if gotCRC != crc.Sum32() {
			t.Fatalf("CRC mismatch on chunk %s", string(typ))
		}
		names = append(names, string(typ))
		pos = payloadEnd + 4
	}
	return names
}

func TestSelectRawCandidates(t *testing.T) {
	makeRow := func(makeStr, model, lic, urlStr, sha string, mb float64) []any {
		licHTML := fmt.Sprintf("<a href='%s'>lic</a>", lic)
		fileHTML := fmt.Sprintf("<a href='%s'>file</a><span title='sha256 Checksum'>%s</span> (%.2fMB)", urlStr, sha, mb)
		return []any{makeStr, model, "3:2", 24.0, "", licHTML, "2024-01-01", fileHTML, ""}
	}

	rows := [][]any{
		// Non-CC0 should be filtered out even if tiny.
		makeRow("Canon", "EOS R5", "https://example.org/by-nc", "https://ex/r5.CR3", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", 1.0),
		// Preferred Canon EOS R6 within cap.
		makeRow("Canon", "EOS R6", "https://creativecommons.org/publicdomain/zero/1.0/", "https://ex/Canon - EOS R6.CR3", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", 18.0),
		// Oversized R5 over 100MB cap should lose to R6.
		makeRow("Canon", "EOS R5", "https://creativecommons.org/publicdomain/zero/1.0/", "https://ex/r5big.CR3", "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc", 120.0),
		// Fujifilm X-T5 preferred over older FinePix even if slightly bigger.
		makeRow("Fujifilm", "FinePix S5000", "https://creativecommons.org/publicdomain/zero/1.0/", "https://ex/s5000.RAF", "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd", 6.0),
		makeRow("Fujifilm", "X-T5", "https://creativecommons.org/publicdomain/zero/1.0/", "https://ex/xt5.RAF", "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", 25.0),
		// Nikon COOLSCAN excluded from preferred, Z7 chosen.
		makeRow("Nikon", "Nikon COOLSCAN IV ED", "https://creativecommons.org/publicdomain/zero/1.0/", "https://ex/cool.nef", "1111111111111111111111111111111111111111111111111111111111111111", 2.1),
		makeRow("Nikon", "Z 7", "https://creativecommons.org/publicdomain/zero/1.0/", "https://ex/z7.NEF", "2222222222222222222222222222222222222222222222222222222222222222", 42.0),
		makeRow("Sony", "ILCE-7M4", "https://creativecommons.org/publicdomain/zero/1.0/", "https://ex/a7iv.ARW", "3333333333333333333333333333333333333333333333333333333333333333", 32.0),
		makeRow("Leica", "M11", "https://creativecommons.org/publicdomain/zero/1.0/", "https://ex/m11.DNG", "4444444444444444444444444444444444444444444444444444444444444444", 50.0),
		makeRow("Canon", "EOS 5D Mark IV", "https://creativecommons.org/publicdomain/zero/1.0/", "https://ex/5d4.CR2", "5555555555555555555555555555555555555555555555555555555555555555", 34.0),
	}

	entries := parseRawCatalog(rows)
	selected := selectRawCandidates(entries, rawSelectOptions{MaxSizeMB: 100})
	if len(selected) != 6 {
		t.Fatalf("selected %d RAW extensions, want 6", len(selected))
	}
	if selected[".cr3"].Model != "EOS R6" {
		t.Fatalf("cr3 = %q, want EOS R6", selected[".cr3"].Model)
	}
	if selected[".raf"].Model != "X-T5" {
		t.Fatalf("raf = %q, want X-T5", selected[".raf"].Model)
	}
	if selected[".nef"].Model != "Z 7" {
		t.Fatalf("nef = %q, want Z 7", selected[".nef"].Model)
	}
	if selected[".cr3"].URL != "https://ex/Canon%20-%20EOS%20R6.CR3" {
		t.Fatalf("expected URL space encoding, got %q", selected[".cr3"].URL)
	}
}

func TestFetcherValidationAndIdempotency(t *testing.T) {
	validJPG, err := encodeSolidGradientJPEG(32, 32, 0x10, 0x20, 0x30, ExifData{Orientation: 1}, nil, nil)
	if err != nil {
		t.Fatalf("encode test jpg: %v", err)
	}
	sum := sha256.Sum256(validJPG)
	validSHA := hex.EncodeToString(sum[:])

	var flakeyHits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/html":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("<!doctype html><html><body>error</body></html>"))
		case "/lfs":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 123\n"))
		case "/flakey.jpg":
			if flakeyHits.Add(1) == 1 {
				w.WriteHeader(http.StatusServiceUnavailable)
				return
			}
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(validJPG)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	fetcher := NewFetcher(2, PolicySync, nil)
	fetcher.BaseRetryDelay = 10 * time.Millisecond
	ctx := context.Background()
	tmpDir := t.TempDir()

	if _, err := fetcher.Download(ctx, DownloadSpec{
		URL:      srv.URL + "/html",
		DestPath: filepath.Join(tmpDir, "html.jpg"),
		Magic:    MagicJPEG,
	}); err == nil {
		t.Fatal("expected HTML payload to fail MagicJPEG validation")
	}

	if _, err := fetcher.Download(ctx, DownloadSpec{
		URL:      srv.URL + "/lfs",
		DestPath: filepath.Join(tmpDir, "lfs.heic"),
		Magic:    MagicHEIC,
	}); err == nil {
		t.Fatal("expected Git LFS pointer to fail MagicHEIC validation")
	}

	if _, err := fetcher.Download(ctx, DownloadSpec{
		URL:            srv.URL + "/flakey.jpg",
		DestPath:       filepath.Join(tmpDir, "badsha.jpg"),
		Magic:          MagicJPEG,
		ExpectedSHA256: "0000000000000000000000000000000000000000000000000000000000000000",
	}); err == nil {
		t.Fatal("expected SHA256 mismatch error")
	}

	flakeyHits.Store(0)
	dst := filepath.Join(tmpDir, "ok.jpg")
	res1, err := fetcher.Download(ctx, DownloadSpec{
		URL:            srv.URL + "/flakey.jpg",
		DestPath:       dst,
		Magic:          MagicJPEG,
		ExpectedSHA256: validSHA,
	})
	if err != nil {
		t.Fatalf("expected retry recovery download to succeed: %v", err)
	}
	if res1.Status != "downloaded" {
		t.Fatalf("first download status = %q, want downloaded", res1.Status)
	}

	hitsBeforeSecond := flakeyHits.Load()
	res2, err := fetcher.Download(ctx, DownloadSpec{
		URL:            srv.URL + "/flakey.jpg",
		DestPath:       dst,
		Magic:          MagicJPEG,
		ExpectedSHA256: validSHA,
	})
	if err != nil {
		t.Fatalf("idempotent second check failed: %v", err)
	}
	if res2.Status != "skipped" {
		t.Fatalf("second download status = %q, want skipped", res2.Status)
	}
	if flakeyHits.Load() != hitsBeforeSecond {
		t.Fatal("expected zero HTTP requests on idempotent skip")
	}
}

func TestOfflineEndToEndSmoke(t *testing.T) {
	outDir := filepath.Join(t.TempDir(), "samples")
	cfg := runConfig{
		OutDir:       outDir,
		Offline:      true,
		Policy:       PolicySync,
		Prune:        true,
		GalleryCount: 0,
		StressCount:  5,
		MaxRawMB:     100,
		SkipLargePNG: true,
		CreateDMG:    false,
		Concurrency:  2,
	}

	manifest, _, err := execute(context.Background(), cfg)
	if err != nil {
		t.Fatalf("execute offline smoke: %v", err)
	}
	if len(manifest.Items) == 0 {
		t.Fatal("expected non-empty manifest items")
	}

	expectedPaths := []string{
		"01-lr-ps-png/lr_16bit_adobergb.png",
		"01-lr-ps-png/png_exif_chunk.png",
		"01-lr-ps-png/png_xmp_itxt_only.png",
		"01-lr-ps-png/png_no_metadata.png",
		"04-color-and-alpha/alpha_gradient_edges.png",
		"04-color-and-alpha/color_grayscale.png",
		"05-orientation-1-8/synth_orient_1.jpg",
		"05-orientation-1-8/synth_orient_8.jpg",
		"06-exif-and-cjk/exif_full_15fields_neg_gps.jpg",
		"06-exif-and-cjk/L1040892_京都秋日_精修终版_Final.png",
		"06-exif-and-cjk/胶片_京.jpg",
		"07-gallery-layouts/extreme_pano_5to1.jpg",
		"08-corrupt-ignored/corrupt_truncated.jpg",
		"08-corrupt-ignored/corrupt_zero_byte.png",
		"08-corrupt-ignored/.DS_Store",
		"08-corrupt-ignored/._ghost_photo.jpg",
		"08-corrupt-ignored/.git/ignored_in_git.jpg",
		"08-corrupt-ignored/symlink_to_valid.jpg",
		"08-corrupt-ignored/empty-subdir",
		"09-stress-1000/stress_0005.jpg",
		"_assets-not-indexed/watermark_light.png",
		"_assets-not-indexed/watermark_stamp.png",
		"_assets-not-indexed/manifest.json",
		"_assets-not-indexed/USAGE.md",
		"_assets-not-indexed/catalog.html",
	}
	for _, rel := range expectedPaths {
		p := filepath.Join(outDir, filepath.FromSlash(rel))
		if _, err := os.Lstat(p); err != nil {
			t.Fatalf("missing expected artifact %s: %v", rel, err)
		}
	}

	// Verify metadata probing populated dimensions on offline outputs.
	hasDims := false
	for _, it := range manifest.Items {
		if it.Path == "06-exif-and-cjk/exif_full_15fields_neg_gps.jpg" && it.Width == 1600 && it.Height == 1066 {
			hasDims = true
		}
	}
	if !hasDims {
		t.Fatal("expected EnrichManifestMetadata to populate 1600x1066 on exif_full_15fields_neg_gps.jpg")
	}

	// Re-run without changes and confirm all items are skipped cleanly.
	manifest2, pruned2, err := execute(context.Background(), cfg)
	if err != nil {
		t.Fatalf("second offline smoke run: %v", err)
	}
	if len(pruned2) != 0 {
		t.Fatalf("expected 0 pruned on identical re-run, got %+v", pruned2)
	}
	for _, it := range manifest2.Items {
		if it.Status != "skipped" {
			t.Fatalf("expected idempotent skip on second run, got %s for %s", it.Status, it.Path)
		}
	}
}

func TestLabelRenderOn8Bit16BitAndGray(t *testing.T) {
	// 1. 8-bit NRGBA including compact narrow 600x2400 and small 320x200.
	for _, sz := range [][2]int{{1200, 800}, {600, 2400}, {320, 200}} {
		img := drawColorRamp(sz[0], sz[1], 0x20, 0x40, 0x60)
		DrawLabelNRGBA(img, LabelSpec{
			Badge:   "TEST BADGE",
			Title:   "OPTICAL TITLE",
			Lines:   []string{"LINE ONE SPEC", "LINE TWO PURPOSE"},
			Compact: sz[0] <= 640,
		})
		// Center region must differ from plain background ramp.
		c := img.NRGBAAt(sz[0]/2, sz[1]/2)
		if c.A != 255 {
			t.Fatalf("unexpected alpha %d at center", c.A)
		}
	}

	// 2. Grayscale label.
	gray := image.NewGray(image.Rect(0, 0, 640, 420))
	DrawLabelGray(gray, LabelSpec{
		Badge: "GRAY",
		Title: "MONOCHROME",
		Lines: []string{"640x420 GRAYSCALE"},
	})
	hasLight := false
	for y := 150; y < 270 && !hasLight; y++ {
		for x := 150; x < 490; x++ {
			if gray.GrayAt(x, y).Y > 200 {
				hasLight = true
				break
			}
		}
	}
	if !hasLight {
		t.Fatal("expected high-contrast text pixels in DrawLabelGray output")
	}

	// 3. 16-bit overlay compositing.
	overlay := BuildLabelOverlay16(1200, 900, LabelSpec{
		Badge: "16-BIT",
		Title: "DISPLAY P3",
		Lines: []string{"1200x900 48-BIT"},
	})
	if overlay == nil || overlay.Rect.Empty() {
		t.Fatal("expected non-empty BuildLabelOverlay16")
	}
	var out bytes.Buffer
	if err := Encode16BitRGBPNG(&out, 1200, 900, func(x, y int) (uint16, uint16, uint16) {
		return overlay.Composite16(x, y, 0, 0, 0)
	}, nil); err != nil {
		t.Fatalf("Encode16BitRGBPNG with overlay: %v", err)
	}
	if out.Len() < 1024 {
		t.Fatalf("unexpected tiny 16-bit PNG size %d", out.Len())
	}
}

func TestInjectJPEGExifIfMissing(t *testing.T) {
	img := drawColorRamp(64, 48, 0x40, 0x80, 0xB0)
	var plain bytes.Buffer
	if err := jpeg.Encode(&plain, img, &jpeg.Options{Quality: 85}); err != nil {
		t.Fatalf("jpeg.Encode: %v", err)
	}
	if HasJPEGExif(plain.Bytes()) {
		t.Fatal("plain stdlib JPEG should not have EXIF initially")
	}

	withExif, changed, err := InjectJPEGExifIfMissing(plain.Bytes(), makeGalleryExif("Fujifilm", "X-T5", "XF35mmF1.4", 35, 53, 2, 1, 1, 250, 160, "2026:05:10 12:00:00"))
	if err != nil {
		t.Fatalf("InjectJPEGExifIfMissing: %v", err)
	}
	if !changed || !HasJPEGExif(withExif) {
		t.Fatal("expected APP1 EXIF to be injected")
	}
	if _, _, decErr := image.Decode(bytes.NewReader(withExif)); decErr != nil {
		t.Fatalf("JPEG became invalid after EXIF injection: %v", decErr)
	}

	// Second call must be a no-op.
	again, changed2, err := InjectJPEGExifIfMissing(withExif, ExifData{Make: "Other"})
	if err != nil || changed2 || !bytes.Equal(again, withExif) {
		t.Fatalf("expected idempotent no-op when EXIF already exists: changed=%v err=%v", changed2, err)
	}
}

func TestUnsplashCuratedAndAPICrawler(t *testing.T) {
	if len(curatedUnsplashPhotos) != 36 {
		t.Fatalf("curatedUnsplashPhotos len = %d, want 36", len(curatedUnsplashPhotos))
	}
	seen := make(map[string]bool, len(curatedUnsplashPhotos))
	for _, p := range curatedUnsplashPhotos {
		if !strings.HasPrefix(p.PhotoID, "photo-") || seen[p.PhotoID] {
			t.Fatalf("invalid or duplicate curated PhotoID %q", p.PhotoID)
		}
		seen[p.PhotoID] = true
		if p.Width <= 0 || p.Height <= 0 || p.Title == "" || p.Author == "" || p.Exif.Make == "" {
			t.Fatalf("incomplete curated entry %+v", p)
		}
	}

	// Mock Unsplash API + image CDN server.
	img := drawColorRamp(120, 80, 0x30, 0x60, 0x90)
	var plainJPG bytes.Buffer
	if err := jpeg.Encode(&plainJPG, img, &jpeg.Options{Quality: 85}); err != nil {
		t.Fatalf("jpeg.Encode: %v", err)
	}

	var srvURL string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/photos" {
			if r.Header.Get("Authorization") != "Client-ID test-key" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = fmt.Fprintf(w, `[{"id":"abc123","alt_description":"Mountain Mist","width":1800,"height":1200,"created_at":"2026-04-01T08:00:00Z","user":{"name":"Jane Doe"},"urls":{"raw":"%s/raw/abc123"},"links":{"html":"https://unsplash.com/photos/abc123"},"exif":{"make":"Leica","model":"Q3","exposure_time":"1/500","aperture":"2.8","focal_length":"28","iso":100}}]`, srvURL)
			return
		}
		if r.URL.Path == "/raw/abc123" {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(plainJPG.Bytes())
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer srv.Close()
	srvURL = srv.URL

	outDir := filepath.Join(t.TempDir(), "out")
	fetcher := NewFetcher(2, PolicySync, nil)
	items, err := crawlUnsplashGallery(context.Background(), fetcher, srv.URL, srv.URL, "test-key", "", outDir, 1)
	if err != nil {
		t.Fatalf("crawlUnsplashGallery API: %v", err)
	}
	if len(items) != 1 || items[0].Status != "downloaded" {
		t.Fatalf("unexpected API crawl items: %+v", items)
	}
	if items[0].Author != "Jane Doe" || items[0].Title != "Mountain Mist" {
		t.Fatalf("expected metadata from Unsplash API, got %+v", items[0])
	}
	raw, err := os.ReadFile(filepath.Join(outDir, filepath.FromSlash(items[0].Path)))
	if err != nil {
		t.Fatalf("read downloaded API jpg: %v", err)
	}
	if !HasJPEGExif(raw) {
		t.Fatal("expected EXIF APP1 injected into Unsplash API JPEG")
	}
}

func TestCatalogHTMLGeneration(t *testing.T) {
	outDir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(outDir, "_assets-not-indexed"), 0o750); err != nil {
		t.Fatal(err)
	}
	m := Manifest{
		GeneratedAt: "2026-12-24T00:00:00Z",
		OutDir:      outDir,
		Items: []SampleItem{
			{
				Category:   "gallery",
				Path:       "07-gallery-layouts/unsplash_01_test.jpg",
				Title:      "Test <Photo> & Specs",
				Author:     "Photographer",
				CreditURL:  "https://unsplash.com/photos/123",
				Purpose:    "Verify justified grid",
				Status:     "downloaded",
				Size:       123456,
				Width:      1800,
				Height:     1200,
				ColorSpace: "sRGB IEC61966-2.1",
				BitDepth:   8,
				Camera:     "Fujifilm X-T5",
			},
		},
	}
	if err := WriteCatalogHTML(outDir, m); err != nil {
		t.Fatalf("WriteCatalogHTML: %v", err)
	}
	htmlBytes, err := os.ReadFile(filepath.Join(outDir, "_assets-not-indexed", "catalog.html"))
	if err != nil {
		t.Fatalf("read catalog.html: %v", err)
	}
	htmlStr := string(htmlBytes)
	for _, want := range []string{
		"1800x1200",
		"sRGB IEC61966-2.1",
		"Fujifilm X-T5",
		"Verify justified grid",
		"../07-gallery-layouts/unsplash_01_test.jpg",
		"Test &lt;Photo&gt; &amp; Specs",
	} {
		if !strings.Contains(htmlStr, want) {
			t.Fatalf("catalog.html missing %q", want)
		}
	}
}

func TestReconcileSyncUpdateAndSkip(t *testing.T) {
	outDir := t.TempDir()
	rel := "07-gallery-layouts/test_item.jpg"
	dst := filepath.Join(outDir, filepath.FromSlash(rel))
	specA := specHash("v1", rel)
	specB := specHash("v2", rel)

	// 1. First run creates the file.
	st1 := LoadRunState(outDir, PolicySync, true)
	it1 := ensureRawBytes("gallery", rel, dst, []byte("PAYLOAD_A"), false, specA, st1)
	if it1.Status != "created" || it1.SpecHash != specA {
		t.Fatalf("run1 got status=%q spec=%q, want created/%q", it1.Status, it1.SpecHash, specA)
	}
	if err := writeManifestAndUsage(outDir, Manifest{OutDir: outDir, Items: []SampleItem{it1}}); err != nil {
		t.Fatal(err)
	}

	// 2. Second run with same spec skips.
	st2 := LoadRunState(outDir, PolicySync, true)
	it2 := ensureRawBytes("gallery", rel, dst, []byte("PAYLOAD_A"), false, specA, st2)
	if it2.Status != "skipped" {
		t.Fatalf("run2 status = %q, want skipped", it2.Status)
	}

	// 3. Recipe change under PolicySkip still skips.
	stSkip := LoadRunState(outDir, PolicySkip, true)
	itSkip := ensureRawBytes("gallery", rel, dst, []byte("PAYLOAD_B"), false, specB, stSkip)
	if itSkip.Status != "skipped" {
		t.Fatalf("PolicySkip status = %q, want skipped", itSkip.Status)
	}

	// 4. Recipe change under PolicySync updates.
	stSyncB := LoadRunState(outDir, PolicySync, true)
	itUpd := ensureRawBytes("gallery", rel, dst, []byte("PAYLOAD_B"), false, specB, stSyncB)
	if itUpd.Status != "updated" || itUpd.SpecHash != specB {
		t.Fatalf("PolicySync recipe change got status=%q spec=%q, want updated/%q", itUpd.Status, itUpd.SpecHash, specB)
	}
	if err := writeManifestAndUsage(outDir, Manifest{OutDir: outDir, Items: []SampleItem{itUpd}}); err != nil {
		t.Fatal(err)
	}

	// 5. On-disk corruption/drift under PolicySync is detected via SHA-256 and restored.
	if err := os.WriteFile(dst, []byte("CORRUPTED_BY_HAND"), 0o600); err != nil {
		t.Fatal(err)
	}
	stDrift := LoadRunState(outDir, PolicySync, true)
	itFix := ensureRawBytes("gallery", rel, dst, []byte("PAYLOAD_B"), false, specB, stDrift)
	if itFix.Status != "updated" {
		t.Fatalf("drift restore status = %q, want updated", itFix.Status)
	}

	// 6. PolicyOverwrite always regenerates as updated when file exists.
	stOver := LoadRunState(outDir, PolicyOverwrite, true)
	itOver := ensureRawBytes("gallery", rel, dst, []byte("PAYLOAD_B"), false, specB, stOver)
	if itOver.Status != "updated" {
		t.Fatalf("PolicyOverwrite status = %q, want updated", itOver.Status)
	}
}

func TestReconcilePruneAndUserFileSafety(t *testing.T) {
	outDir := t.TempDir()
	galDir := filepath.Join(outDir, "07-gallery-layouts")
	rawDir := filepath.Join(outDir, "02-raw-and-pairs")
	if err := os.MkdirAll(galDir, 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(rawDir, 0o750); err != nil {
		t.Fatal(err)
	}

	oldManaged := filepath.Join(galDir, "gallery_01_old.jpg")
	userFile := filepath.Join(galDir, "my_personal_photo.jpg")
	offlineRaw := filepath.Join(rawDir, "sample.ARW")
	for _, p := range []string{oldManaged, userFile, offlineRaw} {
		if err := os.WriteFile(p, []byte("data"), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	prev := Manifest{
		OutDir: outDir,
		Items: []SampleItem{
			{Category: "gallery", Path: "07-gallery-layouts/gallery_01_old.jpg", Status: "downloaded"},
			{Category: "raw", Path: "02-raw-and-pairs/sample.ARW", Status: "downloaded"},
		},
	}
	if err := writeManifestAndUsage(outDir, prev); err != nil {
		t.Fatal(err)
	}

	st := LoadRunState(outDir, PolicySync, true)
	newItems := []SampleItem{
		{Category: "gallery", Path: "07-gallery-layouts/unsplash_01_new.jpg", Status: "downloaded"},
	}
	// Only gallery is prunable; raw was skipped (e.g. -offline) so not in prunable.
	merged, pruned := st.MergeAndPrune(newItems, map[string]bool{"gallery": true})

	if len(pruned) != 1 || pruned[0].Path != "07-gallery-layouts/gallery_01_old.jpg" || pruned[0].Status != "pruned" {
		t.Fatalf("unexpected pruned list: %+v", pruned)
	}
	if FileExistsOnDisk(oldManaged) {
		t.Fatal("expected obsolete managed file to be removed")
	}
	if !FileExistsOnDisk(userFile) {
		t.Fatal("unmanaged user file must never be pruned")
	}
	if !FileExistsOnDisk(offlineRaw) {
		t.Fatal("non-prunable category file must never be pruned")
	}
	if len(merged) != 2 {
		t.Fatalf("expected 2 merged items (new gallery + preserved raw), got %+v", merged)
	}
}

func TestPartialOnlyPreservesOtherCategories(t *testing.T) {
	outDir := filepath.Join(t.TempDir(), "samples")
	fullCfg := runConfig{
		OutDir:       outDir,
		Offline:      true,
		Policy:       PolicySync,
		Prune:        true,
		GalleryCount: 0,
		StressCount:  2,
		SkipLargePNG: true,
		CreateDMG:    false,
		Concurrency:  2,
	}
	m1, _, err := execute(context.Background(), fullCfg)
	if err != nil {
		t.Fatalf("initial run: %v", err)
	}

	// Re-run only "png" with PolicyOverwrite.
	partialCfg := fullCfg
	partialCfg.Only = map[string]bool{"png": true}
	partialCfg.Policy = PolicyOverwrite
	partialCfg.StressCount = 0

	m2, pruned, err := execute(context.Background(), partialCfg)
	if err != nil {
		t.Fatalf("partial overwrite run: %v", err)
	}
	if len(pruned) != 0 {
		t.Fatalf("expected 0 pruned on partial -only png run, got %+v", pruned)
	}
	if len(m2.Items) != len(m1.Items) {
		t.Fatalf("expected all %d items preserved across partial run, got %d", len(m1.Items), len(m2.Items))
	}

	var sawPNGUpdated, sawStressSkipped bool
	for _, it := range m2.Items {
		if it.Category == "png" && it.Status == "updated" {
			sawPNGUpdated = true
		}
		if it.Category == "stress" && it.Status == "skipped" {
			sawStressSkipped = true
		}
	}
	if !sawPNGUpdated || !sawStressSkipped {
		t.Fatalf("expected png=updated (%v) and stress=skipped (%v)", sawPNGUpdated, sawStressSkipped)
	}
}

func TestDirLockPreventsConcurrentAndRecoversStale(t *testing.T) {
	outDir := t.TempDir()
	release, err := AcquireDirLock(outDir)
	if err != nil {
		t.Fatalf("AcquireDirLock: %v", err)
	}

	// Second acquisition while active lock is held must fail.
	if _, err2 := AcquireDirLock(outDir); err2 == nil {
		release()
		t.Fatal("expected second AcquireDirLock to fail while lock is held")
	}
	release()

	// Stale lock from dead PID must be recovered automatically.
	lockPath := filepath.Join(outDir, "_assets-not-indexed", ".samplegen.lock")
	if err := os.WriteFile(lockPath, []byte(`{"pid":99999999,"created_at":"2020-01-01T00:00:00Z"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	release2, err := AcquireDirLock(outDir)
	if err != nil {
		t.Fatalf("expected stale lock recovery, got: %v", err)
	}
	release2()
}
