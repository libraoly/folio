package main

import (
	"bytes"
	"context"
	"fmt"
	"html/template"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"os"
	"path/filepath"
	"strings"
)

// EnrichManifestMetadata probes real dimensions, color spaces, bit depth, alpha, and camera
// for every valid image in items (network downloads, small images, RAWs, and synthesized files).
func EnrichManifestMetadata(ctx context.Context, outDir string, items []SampleItem) {
	probeIndices := make([]int, 0, len(items))
	probePaths := make([]string, 0, len(items))

	for i := range items {
		it := &items[i]
		if it.Status == "skipped" && it.Width > 0 && it.Height > 0 {
			continue
		}
		if !shouldProbeItem(*it) {
			continue
		}
		abs := filepath.Join(outDir, filepath.FromSlash(it.Path))
		if info, err := os.Lstat(abs); err != nil || info.IsDir() || info.Size() == 0 || info.Mode()&os.ModeSymlink != 0 {
			continue
		}
		probeIndices = append(probeIndices, i)
		probePaths = append(probePaths, abs)
	}

	sipsMap := ProbeImagesWithSips(ctx, probePaths)

	for k, idx := range probeIndices {
		it := &items[idx]
		abs := probePaths[k]
		info, ok := lookupSipsInfo(sipsMap, abs)
		if !ok || info.Width == 0 || info.Height == 0 {
			if cfg, _, err := decodeImageConfigFallback(abs); err == nil {
				if info.Width == 0 {
					info.Width = cfg.Width
				}
				if info.Height == 0 {
					info.Height = cfg.Height
				}
			}
		}

		if info.Width > 0 {
			it.Width = info.Width
		}
		if info.Height > 0 {
			it.Height = info.Height
		}
		if info.ColorSpace != "" {
			it.ColorSpace = info.ColorSpace
		}
		if info.BitDepth > 0 {
			it.BitDepth = info.BitDepth
		}
		it.HasAlpha = info.HasAlpha
		if cam := joinCamera(info.Make, info.Model); cam != "" {
			it.Camera = cam
		}
	}
}

func lookupSipsInfo(m map[string]ImageInfo, abs string) (ImageInfo, bool) {
	if info, ok := m[filepath.Clean(abs)]; ok {
		return info, true
	}
	if resolved, err := filepath.EvalSymlinks(abs); err == nil {
		if info, ok := m[filepath.Clean(resolved)]; ok {
			return info, true
		}
	}
	return ImageInfo{}, false
}

func shouldProbeItem(it SampleItem) bool {
	if it.Status == "failed" {
		return false
	}
	base := filepath.Base(it.Path)
	if strings.HasPrefix(base, "corrupt_") || strings.HasPrefix(base, "._") || base == ".DS_Store" {
		return false
	}
	ext := strings.ToLower(filepath.Ext(base))
	switch ext {
	case ".png", ".jpg", ".jpeg", ".heic", ".heif", ".webp", ".tif", ".tiff", ".cr3", ".raf", ".arw", ".nef", ".dng", ".cr2":
		return true
	default:
		return false
	}
}

func decodeImageConfigFallback(path string) (image.Config, string, error) {
	f, err := os.Open(path) // #nosec G304 -- verified local sample path.
	if err != nil {
		return image.Config{}, "", err
	}
	defer func() {
		_ = f.Close()
	}()
	return image.DecodeConfig(f)
}

func joinCamera(makeStr, modelStr string) string {
	makeStr = strings.TrimSpace(makeStr)
	modelStr = strings.TrimSpace(modelStr)
	if makeStr == "" && modelStr == "" {
		return ""
	}
	if makeStr == "" {
		return modelStr
	}
	if modelStr == "" {
		return makeStr
	}
	if strings.Contains(strings.ToLower(modelStr), strings.ToLower(makeStr)) {
		return modelStr
	}
	return makeStr + " " + modelStr
}

type catalogCardView struct {
	Category   string
	Path       string
	Filename   string
	Title      string
	Author     string
	CreditURL  string
	Purpose    string
	Status     string
	ExtBadge   string
	Dimensions string
	FileSize   string
	ColorSpace string
	BitDepth   string
	HasAlpha   bool
	Camera     string
	CanPreview bool
	IsAlpha    bool
	SearchText string
}

type catalogPageData struct {
	GeneratedAt string
	OutDir      string
	TotalCount  int
	Categories  []string
	Cards       []catalogCardView
}

// WriteCatalogHTML generates a self-contained visual contact sheet at _assets-not-indexed/catalog.html.
func WriteCatalogHTML(outDir string, m Manifest) error {
	catSet := make(map[string]bool)
	var categories []string
	cards := make([]catalogCardView, 0, len(m.Items))

	for _, it := range m.Items {
		if it.Status == "pruned" {
			continue
		}
		if !catSet[it.Category] {
			catSet[it.Category] = true
			categories = append(categories, it.Category)
		}
		ext := strings.ToLower(filepath.Ext(it.Path))
		extBadge := strings.ToUpper(strings.TrimPrefix(ext, "."))
		if extBadge == "" {
			extBadge = "ITEM"
		}
		dims := ""
		if it.Width > 0 && it.Height > 0 {
			dims = fmt.Sprintf("%dx%d", it.Width, it.Height)
		}
		bitStr := ""
		if it.BitDepth > 0 {
			bitStr = fmt.Sprintf("%d-bit", it.BitDepth)
		}
		title := it.Title
		if title == "" {
			title = filepath.Base(it.Path)
		}
		searchBlob := strings.ToLower(strings.Join([]string{
			it.Category, it.Path, title, it.Author, it.Purpose, it.Camera, it.ColorSpace, dims, extBadge,
		}, " "))

		cards = append(cards, catalogCardView{
			Category:   it.Category,
			Path:       it.Path,
			Filename:   filepath.Base(it.Path),
			Title:      title,
			Author:     it.Author,
			CreditURL:  it.CreditURL,
			Purpose:    it.Purpose,
			Status:     it.Status,
			ExtBadge:   extBadge,
			Dimensions: dims,
			FileSize:   formatHumanBytes(it.Size),
			ColorSpace: it.ColorSpace,
			BitDepth:   bitStr,
			HasAlpha:   it.HasAlpha,
			Camera:     it.Camera,
			CanPreview: isBrowserPreviewable(it),
			IsAlpha:    ext == ".png" || ext == ".webp" || ext == ".heic",
			SearchText: searchBlob,
		})
	}

	tmpl, err := template.New("catalog").Parse(catalogHTMLTemplate)
	if err != nil {
		return fmt.Errorf("parse catalog template: %w", err)
	}

	var buf bytes.Buffer
	if err := tmpl.Execute(&buf, catalogPageData{
		GeneratedAt: m.GeneratedAt,
		OutDir:      m.OutDir,
		TotalCount:  len(cards),
		Categories:  categories,
		Cards:       cards,
	}); err != nil {
		return fmt.Errorf("render catalog HTML: %w", err)
	}

	dst := filepath.Join(outDir, "_assets-not-indexed", "catalog.html")
	_, _, err = writeBytesIdempotent(dst, buf.Bytes(), true)
	return err
}

func isBrowserPreviewable(it SampleItem) bool {
	if it.Status == "failed" {
		return false
	}
	base := filepath.Base(it.Path)
	if strings.HasPrefix(base, "corrupt_") || strings.HasPrefix(base, "._") {
		return false
	}
	switch strings.ToLower(filepath.Ext(base)) {
	case ".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif":
		return true
	default:
		return false
	}
}

func formatHumanBytes(n int64) string {
	if n <= 0 {
		return "-"
	}
	const unit = 1024
	if n < unit {
		return fmt.Sprintf("%d B", n)
	}
	div, exp := int64(unit), 0
	for v := n / unit; v >= unit; v /= unit {
		div *= unit
		exp++
	}
	return fmt.Sprintf("%.1f %cB", float64(n)/float64(div), "KMGTPE"[exp])
}

const catalogHTMLTemplate = `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Folio Sample Assets Catalog</title>
<style>
  :root {
    --bg: #111111; --surface: #181818; --elevated: #222222; --border: rgba(255,255,255,0.1);
    --fg: #f2f2f2; --muted: #a0a0a6; --accent: #e0524d; --chip: #252528;
  }
  [data-theme="light"] {
    --bg: #f5f5f5; --surface: #ffffff; --elevated: #eaeaea; --border: rgba(0,0,0,0.1);
    --fg: #141414; --muted: #5a5a62; --accent: #b92b27; --chip: #ececee;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--fg); font-family: -apple-system, BlinkMacSystemFont, "Inter", sans-serif; font-size: 13px; }
  header { position: sticky; top: 0; z-index: 10; background: var(--surface); border-bottom: 1px solid var(--border); padding: 12px 20px; display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; }
  .brand { display: flex; align-items: baseline; gap: 12px; }
  .brand h1 { margin: 0; font-size: 15px; font-weight: 600; letter-spacing: -0.01em; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
  .meta { color: var(--muted); font-size: 12px; }
  .controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  input[type="search"] { background: var(--elevated); border: 1px solid var(--border); color: var(--fg); border-radius: 4px; padding: 6px 10px; min-width: 240px; font-size: 12px; }
  button { background: var(--elevated); border: 1px solid var(--border); color: var(--fg); border-radius: 4px; padding: 5px 10px; cursor: pointer; font-size: 12px; }
  button.active { border-color: var(--accent); color: var(--accent); }
  .filters { padding: 10px 20px; display: flex; flex-wrap: wrap; gap: 6px; border-bottom: 1px solid var(--border); background: var(--surface); }
  .grid { padding: 20px; display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 14px; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 4px; overflow: hidden; display: flex; flex-direction: column; }
  .thumb { position: relative; aspect-ratio: 4 / 3; background: var(--elevated); display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .thumb.checker { background-image: linear-gradient(45deg, rgba(128,128,128,0.14) 25%, transparent 25%), linear-gradient(-45deg, rgba(128,128,128,0.14) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.14) 75%), linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.14) 75%); background-size: 16px 16px; background-position: 0 0, 0 8px, 8px -8px, -8px 0; }
  .thumb img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
  .placeholder { text-align: center; padding: 16px; color: var(--muted); }
  .placeholder .big { font-size: 20px; font-weight: 700; color: var(--fg); margin-bottom: 4px; }
  .badge { position: absolute; top: 8px; right: 8px; background: rgba(17,17,17,0.78); color: #f5f5f5; border-radius: 3px; padding: 2px 6px; font-size: 11px; }
  .body { padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
  .title { font-weight: 600; font-size: 13px; line-height: 1.3; word-break: break-word; }
  .path { color: var(--muted); font-size: 11px; word-break: break-all; }
  .specs { display: flex; flex-wrap: wrap; gap: 4px; }
  .chip { background: var(--chip); border-radius: 3px; padding: 2px 6px; font-size: 11px; color: var(--fg); }
  .purpose { color: var(--muted); font-size: 12px; line-height: 1.4; margin-top: auto; padding-top: 4px; border-top: 1px solid var(--border); }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
</style>
</head>
<body>
<header>
  <div class="brand">
    <h1>Folio Sample Assets Catalog</h1>
    <span class="meta mono">{{.TotalCount}} items · {{.OutDir}}</span>
  </div>
  <div class="controls">
    <input id="q" type="search" placeholder="Search filename, dimensions, camera, color..." />
    <button id="themeBtn" type="button">Light / Dark</button>
  </div>
</header>
<div class="filters" id="filters">
  <button type="button" class="active" data-cat="all">All ({{.TotalCount}})</button>
  {{range .Categories}}<button type="button" data-cat="{{.}}">{{.}}</button>{{end}}
</div>
<main class="grid" id="grid">
  {{range .Cards}}
  <article class="card" data-cat="{{.Category}}" data-search="{{.SearchText}}">
    <div class="thumb{{if .IsAlpha}} checker{{end}}">
      {{if .CanPreview}}<img src="../{{.Path}}" alt="{{.Title}}" loading="lazy" />{{else}}<div class="placeholder"><div class="big mono">{{.ExtBadge}}</div><div class="mono">{{.Filename}}</div></div>{{end}}
      <span class="badge mono">{{.ExtBadge}}{{if .Dimensions}} · {{.Dimensions}}{{end}}</span>
    </div>
    <div class="body">
      <div class="title">{{.Title}}</div>
      <div class="path mono">{{.Path}}</div>
      <div class="specs mono">
        <span class="chip">{{.FileSize}}</span>
        {{if .ColorSpace}}<span class="chip">{{.ColorSpace}}</span>{{end}}
        {{if .BitDepth}}<span class="chip">{{.BitDepth}}</span>{{end}}
        {{if .HasAlpha}}<span class="chip">Alpha</span>{{end}}
        {{if .Camera}}<span class="chip">{{.Camera}}</span>{{end}}
      </div>
      {{if .Author}}<div class="meta">Source: {{if .CreditURL}}<a href="{{.CreditURL}}" target="_blank" rel="noreferrer">{{.Author}}</a>{{else}}{{.Author}}{{end}}</div>{{end}}
      {{if .Purpose}}<div class="purpose">{{.Purpose}}</div>{{end}}
    </div>
  </article>
  {{end}}
</main>
<script>
(() => {
  let activeCat = 'all';
  const q = document.getElementById('q');
  const cards = Array.from(document.querySelectorAll('.card'));
  const buttons = Array.from(document.querySelectorAll('#filters button'));
  const apply = () => {
    const term = q.value.trim().toLowerCase();
    for (const c of cards) {
      const catOk = activeCat === 'all' || c.dataset.cat === activeCat;
      const textOk = !term || (c.dataset.search || '').includes(term);
      c.style.display = (catOk && textOk) ? '' : 'none';
    }
  };
  for (const btn of buttons) {
    btn.addEventListener('click', () => {
      activeCat = btn.dataset.cat || 'all';
      for (const b of buttons) b.classList.toggle('active', b === btn);
      apply();
    });
  }
  q.addEventListener('input', apply);
  document.getElementById('themeBtn').addEventListener('click', () => {
    const root = document.documentElement;
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  });
})();
</script>
</body>
</html>
`
