package main

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"sync"
)

const (
	appleHDRGainMapSHA256 = "c690fa4ecc6ae71ee9a926de869a95835a5d41e764ccbc200647e2fb9d0800cc"
	defaultPicsumListURL  = "https://picsum.photos/v2/list"
)

type webAssetSpec struct {
	Category  string
	RelPath   string
	Title     string
	Author    string
	CreditURL string
	Purpose   string
	URL       string
	Magic     MagicKind
	SHA256    string
}

type picsumPhoto struct {
	ID     string `json:"id"`
	Author string `json:"author"`
	URL    string `json:"url"`
}

type galleryRatio struct {
	Name   string
	Width  int
	Height int
}

var galleryRatios = []galleryRatio{
	{Name: "3x2", Width: 1800, Height: 1200},
	{Name: "4x3", Width: 1600, Height: 1200},
	{Name: "16x9", Width: 1920, Height: 1080},
	{Name: "2x3", Width: 1200, Height: 1800},
	{Name: "4x5", Width: 1200, Height: 1500},
	{Name: "9x16", Width: 1080, Height: 1920},
	{Name: "1x1", Width: 1400, Height: 1400},
}

func crawlHEICWebPSamples(ctx context.Context, fetcher *Fetcher, outDir string) []SampleItem {
	specs := []webAssetSpec{
		{
			Category:  "heic-webp-tiff",
			RelPath:   "03-heic-webp-tiff/apple_hdr_gainmap.heic",
			Title:     "iPhone 13 Pro Apple HDR Gain Map HEIC",
			Author:    "johncf/apple-hdr-heic",
			CreditURL: "https://github.com/johncf/apple-hdr-heic",
			Purpose:   "Verify Apple HDR Gain Map + 10-bit Display P3 HEIC sRGB decode without washed-out tone",
			URL:       "https://media.githubusercontent.com/media/johncf/apple-hdr-heic/master/tests/data/hdr-sample.heic",
			Magic:     MagicHEIC,
			SHA256:    appleHDRGainMapSHA256,
		},
		{
			Category:  "heic-webp-tiff",
			RelPath:   "03-heic-webp-tiff/libheif_standard.heic",
			Title:     "libheif Standard HEIC",
			Author:    "strukturag/libheif",
			CreditURL: "https://github.com/strukturag/libheif",
			Purpose:   "Verify standard HEIC container decode & thumbnail generation",
			URL:       "https://raw.githubusercontent.com/strukturag/libheif/master/examples/example.heic",
			Magic:     MagicHEIC,
		},
		{
			Category:  "heic-webp-tiff",
			RelPath:   "03-heic-webp-tiff/libheif_alpha.heic",
			Title:     "libheif Alpha Channel HEIC (512x512)",
			Author:    "strukturag/libheif",
			CreditURL: "https://github.com/strukturag/libheif",
			Purpose:   "Verify HEIC with alpha channel unpremultiplies cleanly and caches PNG thumb",
			URL:       "https://raw.githubusercontent.com/strukturag/libheif/master/tests/data/with-alpha-512x512.heic",
			Magic:     MagicHEIC,
		},
		{
			Category:  "heic-webp-tiff",
			RelPath:   "03-heic-webp-tiff/webp_lossy.webp",
			Title:     "Google WebP Lossy Gallery #1",
			Author:    "Google WebP Gallery",
			CreditURL: "https://developers.google.com/speed/webp/gallery",
			Purpose:   "Verify lossy WebP decode, thumbnailing & badge display",
			URL:       "https://www.gstatic.com/webp/gallery/1.webp",
			Magic:     MagicWebP,
		},
		{
			Category:  "heic-webp-tiff",
			RelPath:   "03-heic-webp-tiff/webp_lossless.webp",
			Title:     "Google WebP Lossless #1",
			Author:    "Google WebP Gallery",
			CreditURL: "https://developers.google.com/speed/webp/gallery2",
			Purpose:   "Verify lossless WebP decode & preview quality",
			URL:       "https://www.gstatic.com/webp/gallery3/1_webp_ll.webp",
			Magic:     MagicWebP,
		},
		{
			Category:  "heic-webp-tiff",
			RelPath:   "03-heic-webp-tiff/webp_alpha_1.webp",
			Title:     "Google WebP Translucent Alpha #1",
			Author:    "Google WebP Gallery",
			CreditURL: "https://developers.google.com/speed/webp/gallery2",
			Purpose:   "Verify WebP alpha channel transparency & PNG thumbnail output",
			URL:       "https://www.gstatic.com/webp/gallery3/1_webp_a.webp",
			Magic:     MagicWebP,
		},
		{
			Category:  "heic-webp-tiff",
			RelPath:   "03-heic-webp-tiff/webp_alpha_3.webp",
			Title:     "Google WebP Translucent Alpha #3",
			Author:    "Google WebP Gallery",
			CreditURL: "https://developers.google.com/speed/webp/gallery2",
			Purpose:   "Verify WebP alpha edges without premultiplication dark halo",
			URL:       "https://www.gstatic.com/webp/gallery3/3_webp_a.webp",
			Magic:     MagicWebP,
		},
	}
	return downloadWebSpecs(ctx, fetcher, outDir, specs)
}

func crawlWebKitGamutSamples(ctx context.Context, fetcher *Fetcher, outDir string) []SampleItem {
	specs := []webAssetSpec{
		{
			Category:  "color",
			RelPath:   "04-color-and-alpha/webkit_logo_p3.png",
			Title:     "WebKit Display P3 Logo Comparison (PNG)",
			Author:    "WebKit Color Gamut",
			CreditURL: "https://webkit.org/blog-files/color-gamut/",
			Purpose:   "Compare hidden P3 wide-gamut detail against sRGB counterpart",
			URL:       "https://webkit.org/blog-files/color-gamut/Webkit-logo-P3.png",
			Magic:     MagicPNG,
		},
		{
			Category:  "color",
			RelPath:   "04-color-and-alpha/webkit_logo_srgb.png",
			Title:     "WebKit sRGB Logo Baseline (PNG)",
			Author:    "WebKit Color Gamut",
			CreditURL: "https://webkit.org/blog-files/color-gamut/",
			Purpose:   "Baseline sRGB pair for WebKit Display P3 color-management check",
			URL:       "https://webkit.org/blog-files/color-gamut/Webkit-logo-sRGB.png",
			Magic:     MagicPNG,
		},
		{
			Category:  "color",
			RelPath:   "04-color-and-alpha/webkit_flower_p3.jpg",
			Title:     "WebKit Display P3 Yellow Flower (JPEG)",
			Author:    "WebKit Color Gamut",
			CreditURL: "https://webkit.org/blog-files/color-gamut/",
			Purpose:   "Verify wide-gamut Display P3 JPEG -> sRGB preview mapping",
			URL:       "https://webkit.org/blog-files/color-gamut/YellowFlower-P3.jpg",
			Magic:     MagicJPEG,
		},
		{
			Category:  "color",
			RelPath:   "04-color-and-alpha/webkit_flower_srgb.jpg",
			Title:     "WebKit sRGB Yellow Flower Baseline (JPEG)",
			Author:    "WebKit Color Gamut",
			CreditURL: "https://webkit.org/blog-files/color-gamut/",
			Purpose:   "Baseline sRGB pair for Yellow Flower P3 JPEG",
			URL:       "https://webkit.org/blog-files/color-gamut/YellowFlower-sRGB.jpg",
			Magic:     MagicJPEG,
		},
	}
	return downloadWebSpecs(ctx, fetcher, outDir, specs)
}

func crawlOrientationSamples(ctx context.Context, fetcher *Fetcher, outDir string) []SampleItem {
	specs := make([]webAssetSpec, 0, 16)
	for i := 1; i <= 8; i++ {
		specs = append(specs,
			webAssetSpec{
				Category:  "orientation",
				RelPath:   fmt.Sprintf("05-orientation-1-8/Landscape_%d.jpg", i),
				Title:     fmt.Sprintf("EXIF Orientation %d (Landscape F)", i),
				Author:    "recurser/exif-orientation-examples",
				CreditURL: "https://github.com/recurser/exif-orientation-examples",
				Purpose:   fmt.Sprintf("Visual orientation=%d check (asymmetric F should display upright)", i),
				URL:       fmt.Sprintf("https://raw.githubusercontent.com/recurser/exif-orientation-examples/master/Landscape_%d.jpg", i),
				Magic:     MagicJPEG,
			},
			webAssetSpec{
				Category:  "orientation",
				RelPath:   fmt.Sprintf("05-orientation-1-8/Portrait_%d.jpg", i),
				Title:     fmt.Sprintf("EXIF Orientation %d (Portrait F)", i),
				Author:    "recurser/exif-orientation-examples",
				CreditURL: "https://github.com/recurser/exif-orientation-examples",
				Purpose:   fmt.Sprintf("Visual orientation=%d check with portrait aspect & dimension swap", i),
				URL:       fmt.Sprintf("https://raw.githubusercontent.com/recurser/exif-orientation-examples/master/Portrait_%d.jpg", i),
				Magic:     MagicJPEG,
			},
		)
	}
	return downloadWebSpecs(ctx, fetcher, outDir, specs)
}

func crawlRealExifSamples(ctx context.Context, fetcher *Fetcher, outDir string) []SampleItem {
	specs := []webAssetSpec{
		{
			Category:  "exif",
			RelPath:   "06-exif-and-cjk/real_exif_gps_nikon.jpg",
			Title:     "Nikon Coolpix Real GPS & EXIF Sample",
			Author:    "ianare/exif-samples",
			CreditURL: "https://github.com/ianare/exif-samples",
			Purpose:   "Verify real camera MakerNote/GPS/EXIF extraction",
			URL:       "https://raw.githubusercontent.com/ianare/exif-samples/master/jpg/gps/DSCN0010.jpg",
			Magic:     MagicJPEG,
		},
		{
			Category:  "exif",
			RelPath:   "06-exif-and-cjk/real_exif_canon_40d.jpg",
			Title:     "Canon EOS 40D Real EXIF Sample",
			Author:    "ianare/exif-samples",
			CreditURL: "https://github.com/ianare/exif-samples",
			Purpose:   "Verify real Canon DSLR EXIF fields in Inspector",
			URL:       "https://raw.githubusercontent.com/ianare/exif-samples/master/jpg/Canon_40D.jpg",
			Magic:     MagicJPEG,
		},
		{
			Category:  "exif",
			RelPath:   "06-exif-and-cjk/real_exif_fuji_e500.jpg",
			Title:     "Fujifilm FinePix E500 Real EXIF Sample",
			Author:    "ianare/exif-samples",
			CreditURL: "https://github.com/ianare/exif-samples",
			Purpose:   "Verify real Fujifilm EXIF parsing",
			URL:       "https://raw.githubusercontent.com/ianare/exif-samples/master/jpg/Fujifilm_FinePix_E500.jpg",
			Magic:     MagicJPEG,
		},
	}
	return downloadWebSpecs(ctx, fetcher, outDir, specs)
}

func crawlGallerySamples(
	ctx context.Context,
	fetcher *Fetcher,
	listBaseURL string,
	outDir string,
	count int,
) ([]SampleItem, error) {
	if count <= 0 {
		return nil, nil
	}
	if listBaseURL == "" {
		listBaseURL = defaultPicsumListURL
	}
	dir := filepath.Join(outDir, "07-gallery-layouts")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return nil, err
	}

	var photos []picsumPhoto
	page := 1
	for len(photos) < count {
		need := count - len(photos)
		if need > 100 {
			need = 100
		}
		listURL := fmt.Sprintf("%s?page=%d&limit=%d", listBaseURL, page, need)
		var batch []picsumPhoto
		if err := fetcher.FetchJSON(ctx, listURL, &batch); err != nil {
			return nil, fmt.Errorf("fetch gallery list page %d: %w", page, err)
		}
		if len(batch) == 0 {
			break
		}
		photos = append(photos, batch...)
		page++
	}
	if len(photos) > count {
		photos = photos[:count]
	}
	if len(photos) == 0 {
		return nil, fmt.Errorf("picsum returned 0 photos from %s", listBaseURL)
	}

	imageBaseURL := "https://picsum.photos"
	if parsed, parseErr := url.Parse(listBaseURL); parseErr == nil && parsed.Scheme != "" && parsed.Host != "" {
		imageBaseURL = parsed.Scheme + "://" + parsed.Host
	}

	specs := make([]webAssetSpec, 0, len(photos))
	for i, p := range photos {
		r := galleryRatios[i%len(galleryRatios)]
		specs = append(specs, webAssetSpec{
			Category:  "gallery",
			RelPath:   fmt.Sprintf("07-gallery-layouts/gallery_%02d_%s_%s.jpg", i+1, r.Name, sanitizeASCII(p.ID)),
			Title:     fmt.Sprintf("Picsum Gallery #%s (%s)", p.ID, r.Name),
			Author:    p.Author,
			CreditURL: p.URL,
			Purpose:   fmt.Sprintf("Multi-aspect (%s) photography for justified grid & ThumbHash", r.Name),
			URL:       fmt.Sprintf("%s/id/%s/%d/%d.jpg", imageBaseURL, p.ID, r.Width, r.Height),
			Magic:     MagicJPEG,
		})
	}
	return downloadWebSpecs(ctx, fetcher, outDir, specs), nil
}

func downloadWebSpecs(ctx context.Context, fetcher *Fetcher, outDir string, specs []webAssetSpec) []SampleItem {
	items := make([]SampleItem, len(specs))
	var wg sync.WaitGroup
	for i, spec := range specs {
		wg.Add(1)
		go func(idx int, s webAssetSpec) {
			defer wg.Done()
			dest := filepath.Join(outDir, filepath.FromSlash(s.RelPath))
			specH := specHash("web", s.URL, s.SHA256)
			res, err := fetcher.Download(ctx, DownloadSpec{
				URL:            s.URL,
				DestPath:       dest,
				RelPath:        s.RelPath,
				SpecHash:       specH,
				Magic:          s.Magic,
				ExpectedSHA256: s.SHA256,
			})
			if err != nil {
				items[idx] = SampleItem{
					Category:  s.Category,
					Path:      s.RelPath,
					Title:     s.Title,
					Author:    s.Author,
					Source:    s.URL,
					CreditURL: s.CreditURL,
					Purpose:   s.Purpose,
					SpecHash:  specH,
					Status:    "failed",
					Error:     err.Error(),
				}
				return
			}
			it := SampleItem{
				Category:  s.Category,
				Path:      s.RelPath,
				Title:     s.Title,
				Author:    s.Author,
				Source:    s.URL,
				CreditURL: s.CreditURL,
				Purpose:   s.Purpose,
				SpecHash:  specH,
				Status:    res.Status,
				Size:      res.Size,
				SHA256:    res.SHA256,
			}
			if res.Prev != nil {
				mergePreservedProbed(&it, *res.Prev)
			}
			items[idx] = it
		}(i, spec)
	}
	wg.Wait()
	return items
}
