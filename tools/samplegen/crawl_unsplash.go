package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
)

const (
	defaultUnsplashAPIBase = "https://api.unsplash.com"
	defaultUnsplashCDNBase = "https://images.unsplash.com"
)

type curatedUnsplashEntry struct {
	PhotoID   string
	Slug      string
	Title     string
	Theme     string
	Author    string
	RatioName string
	Width     int
	Height    int
	Exif      ExifData
}

var curatedUnsplashPhotos = []curatedUnsplashEntry{
	{"photo-1506744038136-46273834b3fb", "yosemite_valley", "Yosemite Valley Mist", "landscape", "Bailey Zindel", "3x2", 1800, 1200, makeGalleryExif("Fujifilm", "X-T5", "XF16-55mmF2.8 R LM WR", 24, 36, 8, 1, 1, 125, 160, "2026:05:14 07:12:00")},
	{"photo-1470071459604-3b5ec3a7fe05", "foggy_ridge", "Alpine Morning Fog", "mountain", "Lukasz Szmigiel", "16x9", 1920, 1080, makeGalleryExif("Sony", "ILCE-7RM5", "FE 24-70mm F2.8 GM II", 35, 35, 11, 1, 1, 250, 100, "2026:03:22 06:45:10")},
	{"photo-1469474968028-56623f02e42e", "sunlit_peaks", "Sunlit Highland Trail", "landscape", "David Marcu", "3x2", 1800, 1200, makeGalleryExif("Nikon", "Z f", "NIKKOR Z 24-70mm f/4 S", 40, 40, 71, 10, 1, 400, 200, "2025:09:18 16:30:22")},
	{"photo-1441974231531-c6227db76b6e", "emerald_forest", "Sunbeams in Forest", "forest", "Sebastian Unrau", "4x3", 1600, 1200, makeGalleryExif("Leica", "Q3", "Summilux 28mm f/1.7 ASPH.", 28, 28, 4, 1, 1, 320, 200, "2025:07:04 09:18:40")},
	{"photo-1501785888041-af3ef285b470", "dolomites_lake", "Dolomites Alpine Lake", "landscape", "Pietro De Grandi", "3x2", 1800, 1200, makeGalleryExif("Canon", "EOS R5", "RF15-35mm F2.8 L IS USM", 18, 18, 9, 1, 1, 160, 100, "2025:08:11 18:05:15")},
	{"photo-1472214103451-9374bd1c798e", "golden_meadow", "Golden Hour Meadow", "landscape", "Robert Lukeman", "16x9", 1920, 1080, makeGalleryExif("Fujifilm", "GFX100 II", "GF45-100mmF4 R LM OIS WR", 65, 51, 8, 1, 1, 500, 160, "2024:10:09 17:42:00")},
	{"photo-1519681393784-d120267933ba", "starry_alpine_night", "Starry Alpine Peak", "night", "Benjamin Voros", "3x2", 1800, 1200, makeGalleryExif("Sony", "ILCE-7SM3", "FE 14mm F1.8 GM", 14, 14, 18, 10, 15, 1, 3200, "2024:11:25 23:18:00")},
	{"photo-1507525428034-b723cf961d3e", "pacific_shore", "Pacific Dawn Tide", "ocean", "Sean Oulashin", "16x9", 1920, 1080, makeGalleryExif("Hasselblad", "X2D 100C", "XCD 2,5/38V", 38, 30, 56, 10, 1, 1000, 64, "2024:06:19 06:15:30")},
	{"photo-1518837695005-2083093ee35b", "deep_ocean_wave", "Deep Ocean Swell", "ocean", "Matt Hardy", "4x3", 1600, 1200, makeGalleryExif("Canon", "EOS R3", "RF70-200mm F2.8 L IS USM", 135, 135, 4, 1, 1, 2000, 400, "2023:12:03 15:20:00")},
	{"photo-1493246507139-91e8fad9978e", "glacial_mirror", "Glacial Lake Reflection", "landscape", "Garrett Parker", "3x2", 1800, 1200, makeGalleryExif("Nikon", "Z 8", "NIKKOR Z 24-120mm f/4 S", 32, 32, 8, 1, 1, 200, 64, "2023:09:27 07:50:12")},
	{"photo-1500530855697-b586d89ba3ee", "open_highway", "Desert Horizon Road", "minimal", "Dino Reichmuth", "4x5", 1200, 1500, makeGalleryExif("Leica", "M11", "Summicron-M 35mm f/2 ASPH.", 35, 35, 56, 10, 1, 800, 125, "2023:05:06 17:10:00")},
	{"photo-1511884642898-4c92249e20b6", "misty_pines", "Misty Pine Canopy", "forest", "Pine Watt", "3x2", 1800, 1200, makeGalleryExif("Fujifilm", "X-H2", "XF50-140mmF2.8 R LM OIS WR", 90, 135, 4, 1, 1, 320, 400, "2022:11:14 08:22:00")},
	{"photo-1486406146926-c627a92ad1ab", "glass_monolith", "Glass Tower Geometry", "architecture", "Sean Pollock", "2x3", 1200, 1800, makeGalleryExif("Sony", "ILCE-7CR", "FE 20mm F1.8 G", 20, 20, 8, 1, 1, 640, 100, "2026:02:11 13:45:00")},
	{"photo-1513635269975-59663e0ac1ad", "london_dusk", "Thames Blue Hour", "city", "Benjamin Davies", "3x2", 1800, 1200, makeGalleryExif("Canon", "EOS R6 Mark II", "RF24-105mm F4 L IS USM", 28, 28, 56, 10, 1, 15, 800, "2025:12:08 17:38:00")},
	{"photo-1540959733332-eab4deabeeaf", "tokyo_crosswalk", "Tokyo Neon Dusk", "night", "Louie Martinez", "2x3", 1200, 1800, makeGalleryExif("Ricoh", "GR IIIx", "GR Lens 26.1mm F2.8", 261, 40, 28, 10, 1, 125, 1600, "2026:04:03 20:14:00")},
	{"photo-1493976040374-85c8e12f0c0e", "kyoto_lanterns", "Kyoto Pagoda Dusk", "street", "Su San Lee", "4x5", 1200, 1500, makeGalleryExif("Fujifilm", "X100VI", "Fujinon 23mm F2", 23, 35, 2, 1, 1, 160, 800, "2025:11:19 18:02:00")},
	{"photo-1519501025264-65ba15a82390", "urban_canyon", "Downtown Light Trails", "night", "Andre Benz", "2x3", 1200, 1800, makeGalleryExif("Sony", "ILCE-7M4", "FE 35mm F1.4 GM", 35, 35, 22, 10, 1, 200, 640, "2024:08:29 21:05:00")},
	{"photo-1477959858617-67f85cf4f1df", "skyline_fog", "City Skyline Above Clouds", "architecture", "Pedro Lastra", "16x9", 1920, 1080, makeGalleryExif("Nikon", "Z 9", "NIKKOR Z 70-200mm f/2.8 VR S", 110, 110, 56, 10, 1, 500, 200, "2024:04:17 07:35:00")},
	{"photo-1514565131-fce0801e5785", "metropolis_night", "Midnight Metropolis", "night", "Lerone Pieters", "1x1", 1400, 1400, makeGalleryExif("Leica", "SL3", "APO-Summicron-SL 50mm f/2", 50, 50, 28, 10, 1, 100, 1250, "2025:01:28 22:40:00")},
	{"photo-1494526585095-c41746248156", "minimal_facade", "Minimalist Timber House", "architecture", "Breno Assis", "4x3", 1600, 1200, makeGalleryExif("Canon", "EOS R5", "TS-E 24mm f/3.5L II", 24, 24, 8, 1, 1, 320, 100, "2023:06:15 11:25:00")},
	{"photo-1509316975850-ff9c5deb0cd9", "sahara_dunes", "Warm Dune Curves", "minimal", "Mark Boss", "9x16", 1080, 1920, makeGalleryExif("Hasselblad", "X2D 100C", "XCD 2,5/55V", 55, 43, 8, 1, 1, 800, 100, "2025:03:09 16:50:00")},
	{"photo-1483728642387-6c3bdd6c93e5", "winter_summit", "Snowy Alpine Summit", "snow", "Daniel Leone", "3x2", 1800, 1200, makeGalleryExif("Nikon", "Z 7II", "NIKKOR Z 14-30mm f/4 S", 20, 20, 11, 1, 1, 1000, 64, "2026:01:12 10:15:00")},
	{"photo-1491002052546-bf38f186af56", "snowy_birches", "High-Key Winter Forest", "snow", "Aaron Burden", "4x3", 1600, 1200, makeGalleryExif("Fujifilm", "X-T5", "XF33mmF1.4 R LM WR", 33, 50, 56, 10, 1, 640, 125, "2025:02:02 09:40:00")},
	{"photo-1517299321609-52687d1bc55a", "arctic_horizon", "Arctic Snow Horizon", "snow", "Jonatan Pie", "16x9", 1920, 1080, makeGalleryExif("Sony", "ILCE-1", "FE 50mm F1.2 GM", 50, 50, 8, 1, 1, 1600, 100, "2024:01:21 12:10:00")},
	{"photo-1504608524841-42fe6f032b4b", "storm_clouds", "Overcast Storm Front", "landscape", "Jonathan Bowers", "4x5", 1200, 1500, makeGalleryExif("Canon", "EOS R5", "RF28-70mm F2 L USM", 45, 45, 56, 10, 1, 500, 200, "2023:10:12 15:55:00")},
	{"photo-1444703686981-a3abbc4d4fe3", "milky_way_silhouette", "Night Sky Silhouette", "night", "Greg Rakozy", "3x2", 1800, 1200, makeGalleryExif("Sony", "ILCE-7RM5", "FE 24mm F1.4 GM", 24, 24, 14, 10, 20, 1, 3200, "2022:08:17 01:30:00")},
	{"photo-1534447677768-be436bb09401", "sunset_ocean_cliff", "Crimson Horizon Sea", "ocean", "Johannes Plenio", "16x9", 1920, 1080, makeGalleryExif("Leica", "Q2", "Summilux 28mm f/1.7 ASPH.", 28, 28, 4, 1, 1, 250, 200, "2023:04:05 18:48:00")},
	{"photo-1516483638261-f4dbaf036963", "cinque_terre_coast", "Cinque Terre Dusk", "street", "Jack Ward", "4x5", 1200, 1500, makeGalleryExif("Fujifilm", "X-Pro3", "XF35mmF1.4 R", 35, 53, 28, 10, 1, 250, 400, "2024:05:24 19:15:00")},
	{"photo-1502602898657-3e91760cbb34", "paris_boulevard", "Paris Eiffel Evening", "city", "Chris Karidis", "3x2", 1800, 1200, makeGalleryExif("Canon", "EOS R6", "RF50mm F1.2 L USM", 50, 50, 2, 1, 1, 320, 400, "2023:07:19 20:05:00")},
	{"photo-1523906834658-6e24ef2386f9", "venice_canal", "Venice Morning Canal", "street", "Damiano Baschiera", "2x3", 1200, 1800, makeGalleryExif("Nikon", "Z f", "NIKKOR Z 40mm f/2", 40, 40, 4, 1, 1, 500, 100, "2025:06:04 07:45:00")},
	{"photo-1508739773434-c26b3d09e071", "pastel_dusk_sky", "Minimal Pastel Twilight", "minimal", "Pawel Czerwinski", "1x1", 1400, 1400, makeGalleryExif("Leica", "M11", "Summilux-M 50mm f/1.4 ASPH.", 50, 50, 56, 10, 1, 125, 200, "2026:06:21 19:50:00")},
	{"photo-1531746020798-e6953c6e8e04", "studio_portrait_soft", "Soft Window Portrait", "portrait", "Aiony Haust", "4x5", 1200, 1500, makeGalleryExif("Sony", "ILCE-7M4", "FE 85mm F1.4 GM", 85, 85, 18, 10, 1, 320, 200, "2025:04:10 14:20:00")},
	{"photo-1506794778202-cad84cf45f1d", "editorial_monochrome", "Editorial Portrait Study", "portrait", "Albert Dera", "2x3", 1200, 1800, makeGalleryExif("Leica", "M11 Monochrom", "APO-Summicron-M 50mm f/2", 50, 50, 2, 1, 1, 500, 400, "2024:09:02 15:10:00")},
	{"photo-1534528741775-53994a69daeb", "natural_light_portrait", "Natural Light Portrait", "portrait", "Michael Dam", "4x5", 1200, 1500, makeGalleryExif("Canon", "EOS R5", "RF85mm F1.2 L USM", 85, 85, 14, 10, 1, 640, 100, "2026:03:05 16:00:00")},
	{"photo-1507003211169-0a1dd7228f2d", "street_portrait_smile", "Street Light Portrait", "portrait", "Joseph Gonzalez", "1x1", 1400, 1400, makeGalleryExif("Fujifilm", "X-T5", "XF56mmF1.2 R WR", 56, 85, 14, 10, 1, 1000, 160, "2023:11:02 11:35:00")},
	{"photo-1464822759023-fed622ff2c3b", "alpine_granite_peak", "Granite Alpine Ridge", "mountain", "Kalen Emsley", "16x9", 1920, 1080, makeGalleryExif("Nikon", "Z 8", "NIKKOR Z 24-70mm f/2.8 S", 28, 28, 8, 1, 1, 640, 64, "2026:07:30 08:40:00")},
}

func makeGalleryExif(
	makeStr, modelStr, lensStr string,
	flNum, fl35 uint32,
	fnNum, fnDen uint32,
	expNum, expDen uint32,
	iso uint16,
	dt string,
) ExifData {
	return ExifData{
		Make:             makeStr,
		Model:            modelStr,
		DateTime:         dt,
		Orientation:      1,
		ExposureNum:      expNum,
		ExposureDen:      expDen,
		FNumberNum:       fnNum,
		FNumberDen:       fnDen,
		ISO:              iso,
		DateTimeOriginal: dt,
		FocalLengthNum:   flNum,
		FocalLengthDen:   1,
		FocalLength35mm:  uint16(fl35), // #nosec G115 -- focal length <= 2000mm.
		LensModel:        lensStr,
	}
}

type unsplashAPIPhoto struct {
	ID             string `json:"id"`
	AltDescription string `json:"alt_description"`
	Description    string `json:"description"`
	Width          int    `json:"width"`
	Height         int    `json:"height"`
	CreatedAt      string `json:"created_at"`
	User           struct {
		Name string `json:"name"`
	} `json:"user"`
	URLs struct {
		Raw string `json:"raw"`
	} `json:"urls"`
	Links struct {
		HTML string `json:"html"`
	} `json:"links"`
	Exif *struct {
		Make         string `json:"make"`
		Model        string `json:"model"`
		ExposureTime string `json:"exposure_time"`
		Aperture     string `json:"aperture"`
		FocalLength  string `json:"focal_length"`
		ISO          int    `json:"iso"`
	} `json:"exif"`
}

func crawlUnsplashGallery(
	ctx context.Context,
	fetcher *Fetcher,
	apiBase string,
	cdnBase string,
	apiKey string,
	picsumURL string,
	outDir string,
	count int,
) ([]SampleItem, error) {
	if count <= 0 {
		return nil, nil
	}
	dir := filepath.Join(outDir, "07-gallery-layouts")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return nil, err
	}

	if apiKey != "" {
		return crawlUnsplashViaAPI(ctx, fetcher, apiBase, apiKey, outDir, count)
	}

	if cdnBase == "" {
		cdnBase = defaultUnsplashCDNBase
	}
	n := min(count, len(curatedUnsplashPhotos))
	items := make([]SampleItem, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(idx int, p curatedUnsplashEntry) {
			defer wg.Done()
			rel := fmt.Sprintf("07-gallery-layouts/unsplash_%02d_%s_%s_%dx%d.jpg", idx+1, p.Slug, p.RatioName, p.Width, p.Height)
			dest := filepath.Join(outDir, filepath.FromSlash(rel))
			dlURL := fmt.Sprintf("%s/%s?auto=format&fit=crop&w=%d&h=%d&q=90&fm=jpg", cdnBase, p.PhotoID, p.Width, p.Height)
			credit := fmt.Sprintf("https://unsplash.com/photos/%s", strings.TrimPrefix(p.PhotoID, "photo-"))
			purpose := fmt.Sprintf("Aesthetic %s (%s) photo for justified grid, ThumbHash & dark/light theme review", p.Theme, p.RatioName)
			specH := specHash("unsplash", p.PhotoID, p.RatioName, strconv.Itoa(p.Width), strconv.Itoa(p.Height), dlURL, p.Exif.Make, p.Exif.Model, p.Exif.DateTimeOriginal)

			res, err := fetcher.Download(ctx, DownloadSpec{
				URL:      dlURL,
				DestPath: dest,
				RelPath:  rel,
				SpecHash: specH,
				Magic:    MagicJPEG,
			})
			if err != nil {
				items[idx] = SampleItem{
					Category:  "gallery",
					Path:      rel,
					Title:     p.Title,
					Author:    p.Author,
					Source:    dlURL,
					CreditURL: credit,
					Purpose:   purpose,
					SpecHash:  specH,
					Status:    "failed",
					Error:     err.Error(),
				}
				return
			}

			size, sha, changed, exifErr := ensureGalleryJPEGExif(dest, p.Exif)
			if exifErr != nil {
				items[idx] = SampleItem{
					Category:  "gallery",
					Path:      rel,
					Title:     p.Title,
					Author:    p.Author,
					Source:    dlURL,
					CreditURL: credit,
					Purpose:   purpose,
					SpecHash:  specH,
					Status:    "failed",
					Error:     exifErr.Error(),
				}
				return
			}
			if size > 0 {
				res.Size = size
				res.SHA256 = sha
			}
			if res.Status == "skipped" && changed {
				res.Status = "updated"
			}

			it := SampleItem{
				Category:  "gallery",
				Path:      rel,
				Title:     p.Title,
				Author:    p.Author,
				Source:    dlURL,
				CreditURL: credit,
				Purpose:   purpose,
				SpecHash:  specH,
				Status:    res.Status,
				Size:      res.Size,
				SHA256:    res.SHA256,
			}
			if res.Prev != nil && res.Status == "skipped" {
				mergePreservedProbed(&it, *res.Prev)
			}
			items[idx] = it
		}(i, curatedUnsplashPhotos[i])
	}
	wg.Wait()

	// Top up from Picsum only if caller explicitly asks for > 36 gallery photos without an API key.
	if count > len(curatedUnsplashPhotos) {
		extra, err := crawlGallerySamples(ctx, fetcher, picsumURL, outDir, count-len(curatedUnsplashPhotos))
		if err != nil {
			return items, err
		}
		items = append(items, extra...)
	}

	return items, nil
}

func crawlUnsplashViaAPI(
	ctx context.Context,
	fetcher *Fetcher,
	apiBase string,
	apiKey string,
	outDir string,
	count int,
) ([]SampleItem, error) {
	if apiBase == "" {
		apiBase = defaultUnsplashAPIBase
	}

	var photos []unsplashAPIPhoto
	page := 1
	for len(photos) < count {
		perPage := min(30, count-len(photos))
		u := fmt.Sprintf("%s/photos?page=%d&per_page=%d&order_by=popular", strings.TrimRight(apiBase, "/"), page, perPage)

		req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Authorization", "Client-ID "+apiKey)
		req.Header.Set("Accept-Version", "v1")
		req.Header.Set("User-Agent", fetcher.UserAgent)

		var batch []unsplashAPIPhoto
		if err := fetcher.FetchJSONRequest(ctx, req, &batch); err != nil {
			return nil, fmt.Errorf("fetch Unsplash API page %d: %w", page, err)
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

	items := make([]SampleItem, len(photos))
	var wg sync.WaitGroup
	for i, p := range photos {
		wg.Add(1)
		go func(idx int, ph unsplashAPIPhoto) {
			defer wg.Done()
			title := strings.TrimSpace(ph.AltDescription)
			if title == "" {
				title = strings.TrimSpace(ph.Description)
			}
			if title == "" {
				title = "Unsplash Photo " + ph.ID
			}
			slug := sanitizeASCII(title)
			if len(slug) > 28 {
				slug = strings.Trim(slug[:28], "_")
			}
			if slug == "" {
				slug = sanitizeASCII(ph.ID)
			}

			rel := fmt.Sprintf("07-gallery-layouts/unsplash_%02d_%s_%s.jpg", idx+1, slug, sanitizeASCII(ph.ID))
			dest := filepath.Join(outDir, filepath.FromSlash(rel))
			sep := "?"
			if strings.Contains(ph.URLs.Raw, "?") {
				sep = "&"
			}
			dlURL := ph.URLs.Raw + sep + "auto=format&fit=max&w=2000&q=90&fm=jpg"
			purpose := "Unsplash API photography sample for justified grid, ThumbHash & EXIF review"
			exifData := unsplashPhotoToExif(ph, idx)
			specH := specHash("unsplash-api", ph.ID, dlURL, exifData.Make, exifData.Model, exifData.DateTimeOriginal)

			res, err := fetcher.Download(ctx, DownloadSpec{
				URL:      dlURL,
				DestPath: dest,
				RelPath:  rel,
				SpecHash: specH,
				Magic:    MagicJPEG,
			})
			if err != nil {
				items[idx] = SampleItem{
					Category:  "gallery",
					Path:      rel,
					Title:     title,
					Author:    ph.User.Name,
					Source:    dlURL,
					CreditURL: ph.Links.HTML,
					Purpose:   purpose,
					SpecHash:  specH,
					Status:    "failed",
					Error:     err.Error(),
				}
				return
			}

			size, sha, changed, exifErr := ensureGalleryJPEGExif(dest, exifData)
			if exifErr != nil {
				items[idx] = SampleItem{
					Category:  "gallery",
					Path:      rel,
					Title:     title,
					Author:    ph.User.Name,
					Source:    dlURL,
					CreditURL: ph.Links.HTML,
					Purpose:   purpose,
					SpecHash:  specH,
					Status:    "failed",
					Error:     exifErr.Error(),
				}
				return
			}
			if size > 0 {
				res.Size = size
				res.SHA256 = sha
			}
			if res.Status == "skipped" && changed {
				res.Status = "updated"
			}

			it := SampleItem{
				Category:  "gallery",
				Path:      rel,
				Title:     title,
				Author:    ph.User.Name,
				Source:    dlURL,
				CreditURL: ph.Links.HTML,
				Purpose:   purpose,
				SpecHash:  specH,
				Status:    res.Status,
				Size:      res.Size,
				SHA256:    res.SHA256,
			}
			if res.Prev != nil && res.Status == "skipped" {
				mergePreservedProbed(&it, *res.Prev)
			}
			items[idx] = it
		}(i, p)
	}
	wg.Wait()
	return items, nil
}

func unsplashPhotoToExif(ph unsplashAPIPhoto, idx int) ExifData {
	fallback := curatedUnsplashPhotos[idx%len(curatedUnsplashPhotos)].Exif
	if ph.Exif == nil {
		return fallback
	}
	out := fallback
	if ph.Exif.Make != "" {
		out.Make = ph.Exif.Make
	}
	if ph.Exif.Model != "" {
		out.Model = ph.Exif.Model
	}
	if ph.Exif.ISO > 0 && ph.Exif.ISO <= 65535 {
		out.ISO = uint16(ph.Exif.ISO) // #nosec G115 -- checked <= 65535.
	}
	if fl, err := strconv.ParseFloat(strings.TrimSpace(ph.Exif.FocalLength), 64); err == nil && fl > 0 {
		out.FocalLengthNum = uint32(math.Round(fl * 10))
		out.FocalLengthDen = 10
	}
	if ap, err := strconv.ParseFloat(strings.TrimSpace(ph.Exif.Aperture), 64); err == nil && ap > 0 {
		out.FNumberNum = uint32(math.Round(ap * 10))
		out.FNumberDen = 10
	}
	if exp := strings.TrimSpace(ph.Exif.ExposureTime); exp != "" {
		if numStr, denStr, ok := strings.Cut(exp, "/"); ok {
			if n, err1 := strconv.ParseUint(numStr, 10, 32); err1 == nil {
				if d, err2 := strconv.ParseUint(denStr, 10, 32); err2 == nil && d > 0 {
					out.ExposureNum = uint32(n)
					out.ExposureDen = uint32(d)
				}
			}
		} else if sec, err := strconv.ParseFloat(exp, 64); err == nil && sec > 0 {
			out.ExposureNum = uint32(math.Round(sec * 100))
			out.ExposureDen = 100
		}
	}
	if len(ph.CreatedAt) >= 19 {
		ts := strings.ReplaceAll(ph.CreatedAt[:10], "-", ":") + " " + ph.CreatedAt[11:19]
		out.DateTimeOriginal = ts
		out.DateTime = ts
	}
	return out
}

func ensureGalleryJPEGExif(path string, exif ExifData) (int64, string, bool, error) {
	data, err := os.ReadFile(path) // #nosec G304 -- downloaded gallery JPEG path.
	if err != nil {
		return 0, "", false, err
	}
	if HasJPEGExif(data) {
		sum := sha256.Sum256(data)
		return int64(len(data)), hex.EncodeToString(sum[:]), false, nil
	}
	enriched, changed, err := InjectJPEGExifIfMissing(data, exif)
	if err != nil {
		return 0, "", false, fmt.Errorf("inject gallery EXIF %s: %w", filepath.Base(path), err)
	}
	if !changed {
		sum := sha256.Sum256(data)
		return int64(len(data)), hex.EncodeToString(sum[:]), false, nil
	}
	sz, sha, wErr := writeBytesIdempotent(path, enriched, true)
	return sz, sha, wErr == nil, wErr
}
