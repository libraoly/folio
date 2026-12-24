package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"syscall"
	"time"
)

// SampleItem records the provenance, recipe fingerprint, probed specs, and outcome for one asset.
type SampleItem struct {
	Category   string `json:"category"`
	Path       string `json:"path"`
	Title      string `json:"title,omitempty"`
	Author     string `json:"author,omitempty"`
	Source     string `json:"source"`
	CreditURL  string `json:"credit_url,omitempty"`
	Purpose    string `json:"purpose,omitempty"`
	SpecHash   string `json:"spec_hash,omitempty"`
	Status     string `json:"status"` // "created" | "updated" | "downloaded" | "skipped" | "pruned" | "failed"
	Size       int64  `json:"size,omitempty"`
	Width      int    `json:"width,omitempty"`
	Height     int    `json:"height,omitempty"`
	ColorSpace string `json:"color_space,omitempty"`
	BitDepth   int    `json:"bit_depth,omitempty"`
	HasAlpha   bool   `json:"has_alpha,omitempty"`
	Camera     string `json:"camera,omitempty"`
	SHA256     string `json:"sha256,omitempty"`
	Error      string `json:"error,omitempty"`
}

// Manifest summarizes one samplegen execution in _assets-not-indexed/manifest.json.
type Manifest struct {
	GeneratedAt string       `json:"generated_at"`
	OutDir      string       `json:"out_dir"`
	Offline     bool         `json:"offline"`
	Items       []SampleItem `json:"items"`
}

type runConfig struct {
	OutDir          string
	Only            map[string]bool
	Offline         bool
	Policy          ExistsPolicy
	Prune           bool
	GalleryCount    int
	GallerySource   string
	UnsplashKey     string
	StressCount     int
	MaxRawMB        float64
	SkipLargePNG    bool
	CreateDMG       bool
	Concurrency     int
	RawCatalog      string
	PicsumURL       string
	UnsplashAPIBase string
	UnsplashCDNBase string
}

var allCategories = []string{
	"png",
	"raw",
	"heic-webp-tiff",
	"color",
	"orientation",
	"exif",
	"gallery",
	"corrupt",
	"stress",
	"dmg",
	"watermarks",
}

func main() {
	if err := runCLI(os.Args[1:]); err != nil {
		fmt.Fprintf(os.Stderr, "samplegen: %v\n", err)
		os.Exit(1)
	}
}

func runCLI(args []string) error {
	homeDir, err := os.UserHomeDir()
	if err != nil {
		homeDir = "."
	}
	defaultOut := filepath.Join(homeDir, "Pictures", "folio-samples")

	fs := flag.NewFlagSet("samplegen", flag.ContinueOnError)
	outDir := fs.String("out", defaultOut, "output root directory for sample assets")
	onlyRaw := fs.String("only", "", "comma-separated subset of categories: "+strings.Join(allCategories, ","))
	offline := fs.Bool("offline", false, "skip remote downloads and synthesize local/fallback samples only")
	onExistsRaw := fs.String("on-exists", string(PolicySync), "how to handle existing files: sync, skip, overwrite")
	prune := fs.Bool("prune", true, "prune obsolete samplegen-managed files for completed categories under sync/overwrite")
	galleryCount := fs.Int("gallery-count", 36, "number of real photography gallery images to fetch")
	gallerySource := fs.String("gallery-source", "unsplash", "gallery photography source: unsplash or picsum")
	unsplashKey := fs.String("unsplash-key", os.Getenv("UNSPLASH_ACCESS_KEY"), "optional Unsplash API Access Key (defaults to UNSPLASH_ACCESS_KEY)")
	stressCount := fs.Int("stress-count", 0, "number of unique-xxhash stress images to generate in 09-stress-1000/")
	maxRawMB := fs.Float64("max-raw-mb", 100, "preferred max size in MB per camera RAW file from raw.pixls.us")
	skipLargePNG := fs.Bool("skip-large-png", false, "skip generating the 4000x3000 16-bit Display P3 PNG")
	createDMG := fs.Bool("create-dmg", runtime.GOOS == "darwin", "create APFS test .dmg volume in _external-volume/ (macOS only)")
	concurrency := fs.Int("concurrency", 4, "max concurrent HTTP downloads")

	if err := fs.Parse(args); err != nil {
		return err
	}

	onlyMap, err := parseOnlyCategories(*onlyRaw)
	if err != nil {
		return err
	}

	policy, err := parseExistsPolicy(*onExistsRaw)
	if err != nil {
		return err
	}

	src := strings.ToLower(strings.TrimSpace(*gallerySource))
	if src != "unsplash" && src != "picsum" {
		return fmt.Errorf("unknown -gallery-source %q (valid: unsplash, picsum)", *gallerySource)
	}

	absOut, err := filepath.Abs(*outDir)
	if err != nil {
		return fmt.Errorf("resolve output path: %w", err)
	}

	cfg := runConfig{
		OutDir:          absOut,
		Only:            onlyMap,
		Offline:         *offline,
		Policy:          policy,
		Prune:           *prune,
		GalleryCount:    *galleryCount,
		GallerySource:   src,
		UnsplashKey:     strings.TrimSpace(*unsplashKey),
		StressCount:     *stressCount,
		MaxRawMB:        *maxRawMB,
		SkipLargePNG:    *skipLargePNG,
		CreateDMG:       *createDMG,
		Concurrency:     *concurrency,
		RawCatalog:      defaultRawCatalogURL,
		PicsumURL:       defaultPicsumListURL,
		UnsplashAPIBase: defaultUnsplashAPIBase,
		UnsplashCDNBase: defaultUnsplashCDNBase,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	manifest, pruned, runErr := execute(ctx, cfg)
	printSummary(manifest, pruned)
	if runErr != nil {
		return runErr
	}
	return nil
}

func parseOnlyCategories(raw string) (map[string]bool, error) {
	if strings.TrimSpace(raw) == "" {
		return nil, nil
	}
	valid := make(map[string]bool, len(allCategories))
	for _, c := range allCategories {
		valid[c] = true
	}
	selected := make(map[string]bool)
	for _, part := range strings.Split(raw, ",") {
		name := strings.TrimSpace(strings.ToLower(part))
		if name == "" {
			continue
		}
		if !valid[name] {
			return nil, fmt.Errorf("unknown category %q (valid: %s)", name, strings.Join(allCategories, ", "))
		}
		selected[name] = true
	}
	return selected, nil
}

func shouldRun(only map[string]bool, category string) bool {
	if len(only) == 0 {
		return true
	}
	return only[category]
}

func execute(ctx context.Context, cfg runConfig) (Manifest, []SampleItem, error) {
	if cfg.Policy == "" {
		cfg.Policy = PolicySync
	}
	if err := os.MkdirAll(cfg.OutDir, 0o750); err != nil {
		return Manifest{}, nil, fmt.Errorf("create output root %s: %w", cfg.OutDir, err)
	}
	if err := os.MkdirAll(filepath.Join(cfg.OutDir, "_assets-not-indexed"), 0o750); err != nil {
		return Manifest{}, nil, fmt.Errorf("create _assets-not-indexed: %w", err)
	}

	releaseLock, err := AcquireDirLock(cfg.OutDir)
	if err != nil {
		return Manifest{}, nil, err
	}
	defer releaseLock()

	state := LoadRunState(cfg.OutDir, cfg.Policy, cfg.Prune)
	fetcher := NewFetcher(cfg.Concurrency, cfg.Policy, state)
	manifest := Manifest{
		GeneratedAt: time.Now().UTC().Format(time.RFC3339),
		OutDir:      cfg.OutDir,
		Offline:     cfg.Offline,
	}

	var newItems []SampleItem
	prunableCats := make(map[string]bool)
	recordCategory := func(cat string, items []SampleItem, allowPrune bool) {
		newItems = append(newItems, items...)
		if !allowPrune {
			return
		}
		for _, it := range items {
			if it.Status == "failed" {
				return
			}
		}
		prunableCats[cat] = true
	}

	if shouldRun(cfg.Only, "png") {
		recordCategory("png", generatePNGSamples(ctx, cfg.OutDir, cfg.SkipLargePNG, state), true)
	}

	if shouldRun(cfg.Only, "raw") {
		if cfg.Offline {
			if err := os.MkdirAll(filepath.Join(cfg.OutDir, "02-raw-and-pairs"), 0o750); err != nil {
				recordCategory("raw", []SampleItem{{Category: "raw", Path: "02-raw-and-pairs", Status: "failed", Error: err.Error()}}, false)
			} else if !hasPrevCategoryItems(state, "raw") {
				recordCategory("raw", []SampleItem{{Category: "raw", Path: "02-raw-and-pairs", Source: "raw.pixls.us", Status: "skipped", Error: "skipped in -offline mode"}}, false)
			}
		} else {
			rawItems, err := crawlRawAndPairs(ctx, fetcher, cfg.RawCatalog, cfg.OutDir, cfg.MaxRawMB, state)
			if err != nil {
				recordCategory("raw", []SampleItem{{Category: "raw", Path: "02-raw-and-pairs", Source: cfg.RawCatalog, Status: "failed", Error: err.Error()}}, false)
			} else {
				recordCategory("raw", rawItems, true)
			}
		}
	}

	if shouldRun(cfg.Only, "heic-webp-tiff") {
		var items []SampleItem
		if !cfg.Offline {
			items = append(items, crawlHEICWebPSamples(ctx, fetcher, cfg.OutDir)...)
		}
		items = append(items, generateDarwinHEICAndTIFFExtras(ctx, cfg.OutDir, state)...)
		recordCategory("heic-webp-tiff", items, !cfg.Offline)
	}

	if shouldRun(cfg.Only, "color") {
		var items []SampleItem
		if !cfg.Offline {
			items = append(items, crawlWebKitGamutSamples(ctx, fetcher, cfg.OutDir)...)
		}
		items = append(items, generateColorAndAlphaSamples(ctx, cfg.OutDir, state)...)
		recordCategory("color", items, !cfg.Offline)
	}

	if shouldRun(cfg.Only, "orientation") {
		var items []SampleItem
		needFallback := cfg.Offline
		if !cfg.Offline {
			webOrient := crawlOrientationSamples(ctx, fetcher, cfg.OutDir)
			items = append(items, webOrient...)
			for _, it := range webOrient {
				if it.Status == "failed" {
					needFallback = true
					break
				}
			}
		}
		if needFallback {
			items = append(items, generateFallbackOrientations1To8(cfg.OutDir, state)...)
		}
		recordCategory("orientation", items, true)
	}

	if shouldRun(cfg.Only, "exif") {
		var items []SampleItem
		if !cfg.Offline {
			items = append(items, crawlRealExifSamples(ctx, fetcher, cfg.OutDir)...)
		}
		items = append(items, generateExifAndCJKSamples(cfg.OutDir, state)...)
		recordCategory("exif", items, !cfg.Offline)
	}

	if shouldRun(cfg.Only, "gallery") {
		var items []SampleItem
		if !cfg.Offline && cfg.GalleryCount > 0 {
			var galItems []SampleItem
			var err error
			if cfg.GallerySource == "picsum" {
				galItems, err = crawlGallerySamples(ctx, fetcher, cfg.PicsumURL, cfg.OutDir, cfg.GalleryCount)
			} else {
				galItems, err = crawlUnsplashGallery(ctx, fetcher, cfg.UnsplashAPIBase, cfg.UnsplashCDNBase, cfg.UnsplashKey, cfg.PicsumURL, cfg.OutDir, cfg.GalleryCount)
			}
			if err != nil {
				items = append(items, SampleItem{Category: "gallery", Path: "07-gallery-layouts", Source: cfg.GallerySource, Status: "failed", Error: err.Error()})
			} else {
				items = append(items, galItems...)
			}
		}
		items = append(items, generateLayoutEdgeSamples(cfg.OutDir, state)...)
		recordCategory("gallery", items, !cfg.Offline)
	}

	if shouldRun(cfg.Only, "corrupt") {
		recordCategory("corrupt", generateCorruptAndIgnoredSamples(cfg.OutDir, state), true)
	}

	if shouldRun(cfg.Only, "stress") && cfg.StressCount > 0 {
		recordCategory("stress", generateStressSamples(ctx, cfg.OutDir, cfg.StressCount, cfg.Concurrency, state), true)
	}

	if shouldRun(cfg.Only, "dmg") && cfg.CreateDMG {
		recordCategory("dmg", generateExternalVolumeDMG(ctx, cfg.OutDir, state), true)
	}

	if shouldRun(cfg.Only, "watermarks") {
		recordCategory("watermarks", generateWatermarkAssets(cfg.OutDir, state), true)
	}

	merged, pruned := state.MergeAndPrune(newItems, prunableCats)
	manifest.Items = merged

	sort.Slice(manifest.Items, func(i, j int) bool {
		if manifest.Items[i].Category != manifest.Items[j].Category {
			return manifest.Items[i].Category < manifest.Items[j].Category
		}
		return manifest.Items[i].Path < manifest.Items[j].Path
	})

	EnrichManifestMetadata(ctx, cfg.OutDir, manifest.Items)

	if err := writeManifestAndUsage(cfg.OutDir, manifest); err != nil {
		return manifest, pruned, fmt.Errorf("write manifest/usage: %w", err)
	}
	if err := WriteCatalogHTML(cfg.OutDir, manifest); err != nil {
		return manifest, pruned, fmt.Errorf("write catalog.html: %w", err)
	}

	var failed []string
	for _, it := range manifest.Items {
		if it.Status == "failed" {
			failed = append(failed, fmt.Sprintf("%s (%s): %s", it.Path, it.Category, it.Error))
		}
	}
	if len(failed) > 0 {
		return manifest, pruned, errors.New("some sample items failed:\n  - " + strings.Join(failed, "\n  - "))
	}
	return manifest, pruned, nil
}

func hasPrevCategoryItems(state *RunState, cat string) bool {
	if state == nil {
		return false
	}
	for _, it := range state.PrevManifest.Items {
		if it.Category == cat && it.Status != "failed" && it.Status != "pruned" && it.Path != "" {
			if FileExistsOnDisk(filepath.Join(state.OutDir, filepath.FromSlash(it.Path))) {
				return true
			}
		}
	}
	return false
}

func writeManifestAndUsage(outDir string, m Manifest) error {
	raw, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	raw = append(raw, '\n')
	manifestPath := filepath.Join(outDir, "_assets-not-indexed", "manifest.json")
	if _, _, err := writeBytesIdempotent(manifestPath, raw, true); err != nil {
		return err
	}

	usage := fmt.Sprintf(`# Folio Sample Assets Usage

Generated at: %s
Root path: %s

## Visual Contact Sheet & Spec Reference

Open [_assets-not-indexed/catalog.html](%s) in any browser to inspect thumbnails, dimensions, color spaces, camera EXIF, and test purpose for every asset (including network downloads and small images).

## Recommended Root Setup in Folio

Add subdirectories 01-* through 08-* (and 09-stress-1000 if generated) to your isolated verification library, or add the subdirectories separately when testing multi-root operations.
Do NOT add _assets-not-indexed or _external-volume as permanent roots:
- _assets-not-indexed/ holds S6 watermark PNGs, manifest.json, and catalog.html.
- _external-volume/folio-external-test.dmg simulates removable storage on macOS:

`+"```bash"+`
# Mount test volume
hdiutil attach "%s"

# Import /Volumes/FolioExternalTest into Folio, then eject to verify offline state:
hdiutil detach "/Volumes/FolioExternalTest"
`+"```"+`
`,
		m.GeneratedAt,
		m.OutDir,
		filepath.Join(m.OutDir, "_assets-not-indexed", "catalog.html"),
		filepath.Join(m.OutDir, "_external-volume", "folio-external-test.dmg"),
	)
	usagePath := filepath.Join(outDir, "_assets-not-indexed", "USAGE.md")
	_, _, err = writeBytesIdempotent(usagePath, []byte(usage), true)
	return err
}

func printSummary(m Manifest, pruned []SampleItem) {
	type counts struct{ created, updated, downloaded, skipped, pruned, failed int }
	byCat := make(map[string]*counts)
	ensureCat := func(cat string) *counts {
		c := byCat[cat]
		if c == nil {
			c = &counts{}
			byCat[cat] = c
		}
		return c
	}

	for _, it := range m.Items {
		c := ensureCat(it.Category)
		switch it.Status {
		case "created":
			c.created++
		case "updated":
			c.updated++
		case "downloaded":
			c.downloaded++
		case "skipped":
			c.skipped++
		case "failed":
			c.failed++
		}
	}
	for _, it := range pruned {
		ensureCat(it.Category).pruned++
	}

	cats := make([]string, 0, len(byCat))
	for k := range byCat {
		cats = append(cats, k)
	}
	sort.Strings(cats)

	fmt.Printf("Sample generation output: %s\n", m.OutDir)
	for _, cat := range cats {
		c := byCat[cat]
		fmt.Printf("  %-15s created=%-3d updated=%-3d downloaded=%-3d skipped=%-3d pruned=%-3d failed=%-3d\n",
			cat, c.created, c.updated, c.downloaded, c.skipped, c.pruned, c.failed)
	}
	fmt.Printf("Visual catalog: %s\n", filepath.Join(m.OutDir, "_assets-not-indexed", "catalog.html"))
}
