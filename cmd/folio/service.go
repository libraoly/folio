package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"folio/internal/library"
	"folio/internal/media"
	"folio/internal/store/sqlcgen"

	"github.com/google/uuid"
	"github.com/wailsapp/wails/v3/pkg/application"
)

const (
	defaultThumbCapBytes int64 = 2 << 30 // 2 GiB local thumbnail cache cap
	thumbBatchSize             = 24
	shutdownWaitTimeout        = 10 * time.Second
)

const (
	eventStateChanged  = "folio:state-changed"
	eventThumbsUpdated = "folio:thumbs-updated"
	eventScanCompleted = "folio:scan-completed"
)

// LibraryDTO describes a registered library shown in the library switcher.
type LibraryDTO struct {
	UUID       string `json:"uuid"`
	Name       string `json:"name"`
	Dir        string `json:"dir"`
	LastOpened int64  `json:"lastOpened"`
	Active     bool   `json:"active"`
}

// RootDTO describes a registered source folder and its online/missing counts.
type RootDTO struct {
	ID           int64  `json:"id"`
	AbsPath      string `json:"absPath"`
	Label        string `json:"label"`
	Status       string `json:"status"`
	OnlineCount  int64  `json:"onlineCount"`
	MissingCount int64  `json:"missingCount"`
	LastScanAt   int64  `json:"lastScanAt"`
}

// AppStateDTO captures active library state, registered folders, and warnings.
type AppStateDTO struct {
	ActiveLibrary LibraryDTO   `json:"activeLibrary"`
	Libraries     []LibraryDTO `json:"libraries"`
	Roots         []RootDTO    `json:"roots"`
	TotalOnline   int64        `json:"totalOnline"`
	TotalMissing  int64        `json:"totalMissing"`
	Warnings      []string     `json:"warnings"`
	Scanning      bool         `json:"scanning"`
}

// AssetDTO represents an indexed photo row rendered in the browse grid.
type AssetDTO struct {
	ID         int64  `json:"id"`
	UUID       string `json:"uuid"`
	Rev        int64  `json:"rev"`
	RootID     int64  `json:"rootId"`
	RelPath    string `json:"relPath"`
	Filename   string `json:"filename"`
	Status     string `json:"status"`
	Format     string `json:"format"`
	Width      int64  `json:"width"`
	Height     int64  `json:"height"`
	Thumbhash  string `json:"thumbhash"`
	Rating     int64  `json:"rating"`
	PickStatus string `json:"pickStatus"`
	CapturedAt int64  `json:"capturedAt"`
	ThumbURL   string `json:"thumbUrl"`
}

// ScanSummaryDTO summarizes a completed scan and thumbnail generation pass.
type ScanSummaryDTO struct {
	LibraryUUID     string   `json:"libraryUuid"`
	OnlineRoots     int      `json:"onlineRoots"`
	OfflineRoots    int      `json:"offlineRoots"`
	NewAssets       int      `json:"newAssets"`
	Relinked        int      `json:"relinked"`
	Updated         int      `json:"updated"`
	Touched         int      `json:"touched"`
	Missing         int      `json:"missing"`
	ThumbsGenerated int      `json:"thumbsGenerated"`
	Errors          []string `json:"errors"`
}

// FolioService exposes library management, folder roots, scanning, and asset browsing to the UI.
type FolioService struct {
	mgr           *library.Manager
	backend       media.Backend
	app           *application.App
	runCtx        context.Context
	thumbCapBytes int64

	scanMu   sync.Mutex
	scanning map[string]bool
}

// NewFolioService constructs a desktop service wired to mgr and backend.
func NewFolioService(mgr *library.Manager, backend media.Backend) *FolioService {
	return &FolioService{
		mgr:           mgr,
		backend:       backend,
		thumbCapBytes: defaultThumbCapBytes,
		scanning:      make(map[string]bool),
	}
}

func (s *FolioService) setApp(app *application.App) {
	s.app = app
}

// ServiceStartup stores the application lifecycle context.
func (s *FolioService) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	if s.mgr == nil {
		return errors.New("library manager is not initialized")
	}
	s.runCtx = ctx
	return nil
}

// ServiceShutdown closes all open library sessions cleanly on app exit.
func (s *FolioService) ServiceShutdown() error {
	if s.mgr == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), shutdownWaitTimeout)
	defer cancel()
	return s.mgr.Close(ctx)
}

// GetAppState returns the active library, registered libraries, folder roots, counts, and warnings.
func (s *FolioService) GetAppState() (AppStateDTO, error) {
	sess := s.mgr.ActiveSession()
	if sess == nil {
		return AppStateDTO{}, errors.New("no active library session")
	}

	ctx := s.opCtx()
	if err := sess.AcquireJob(); err != nil {
		return AppStateDTO{}, err
	}
	defer sess.ReleaseJob()

	q := sess.Store.Queries()
	rootRows, err := q.ListRootsWithCounts(ctx)
	if err != nil {
		return AppStateDTO{}, fmt.Errorf("list roots: %w", err)
	}
	totalOnline, err := q.CountOnlineAssets(ctx)
	if err != nil {
		return AppStateDTO{}, fmt.Errorf("count online assets: %w", err)
	}
	totalMissing, err := q.CountMissingAssets(ctx)
	if err != nil {
		return AppStateDTO{}, fmt.Errorf("count missing assets: %w", err)
	}

	rawLibs := s.mgr.ListLibraries()
	libs := make([]LibraryDTO, 0, len(rawLibs))
	var activeLib LibraryDTO
	for _, entry := range rawLibs {
		isActive := entry.Dir == sess.Dir
		dto := LibraryDTO{
			UUID:       entry.UUID,
			Name:       entry.Name,
			Dir:        entry.Dir,
			LastOpened: entry.LastOpened,
			Active:     isActive,
		}
		if isActive {
			activeLib = dto
		}
		libs = append(libs, dto)
	}
	if activeLib.UUID == "" {
		activeLib = LibraryDTO{
			UUID:   sess.Meta.UUID,
			Name:   sess.Meta.Name,
			Dir:    sess.Dir,
			Active: true,
		}
	}

	roots := make([]RootDTO, 0, len(rootRows))
	for _, row := range rootRows {
		roots = append(roots, RootDTO{
			ID:           row.ID,
			AbsPath:      row.AbsPath,
			Label:        row.Label,
			Status:       row.Status,
			OnlineCount:  row.OnlineCount,
			MissingCount: row.MissingCount,
			LastScanAt:   row.LastScanAt.Int64,
		})
	}

	warnings := mergeWarnings(s.mgr.AppWarnings(), sess.Warnings)

	s.scanMu.Lock()
	isScanning := s.scanning[sess.Meta.UUID]
	s.scanMu.Unlock()

	return AppStateDTO{
		ActiveLibrary: activeLib,
		Libraries:     libs,
		Roots:         roots,
		TotalOnline:   totalOnline,
		TotalMissing:  totalMissing,
		Warnings:      warnings,
		Scanning:      isScanning,
	}, nil
}

// ListAssets returns indexed photos for the active library, or a specific root when rootID > 0.
func (s *FolioService) ListAssets(rootID int64) ([]AssetDTO, error) {
	sess := s.mgr.ActiveSession()
	if sess == nil {
		return nil, errors.New("no active library session")
	}

	ctx := s.opCtx()
	if err := sess.AcquireJob(); err != nil {
		return nil, err
	}
	defer sess.ReleaseJob()

	var rows []sqlcgen.Asset
	var err error
	if rootID > 0 {
		rows, err = sess.Store.Queries().ListAssetsByRoot(ctx, rootID)
	} else {
		rows, err = sess.Store.Queries().ListAssets(ctx)
	}
	if err != nil {
		return nil, fmt.Errorf("list assets: %w", err)
	}

	out := make([]AssetDTO, 0, len(rows))
	for _, a := range rows {
		out = append(out, AssetDTO{
			ID:         a.ID,
			UUID:       a.Uuid,
			Rev:        a.Rev,
			RootID:     a.RootID,
			RelPath:    a.RelPath,
			Filename:   a.Filename,
			Status:     a.Status,
			Format:     a.Format,
			Width:      a.Width,
			Height:     a.Height,
			Thumbhash:  a.Thumbhash,
			Rating:     a.Rating,
			PickStatus: a.PickStatus,
			CapturedAt: a.CapturedAt.Int64,
			ThumbURL:   fmt.Sprintf("/thumbs/%s/%s/%d/grid", sess.Meta.UUID, a.Uuid, a.Rev),
		})
	}
	return out, nil
}

// SwitchLibrary switches the active UI session to the library at dir.
func (s *FolioService) SwitchLibrary(dir string) (AppStateDTO, error) {
	if _, err := s.mgr.SwitchLibrary(s.opCtx(), dir); err != nil {
		return AppStateDTO{}, err
	}
	s.emitEvent(eventStateChanged, s.activeLibraryUUID())
	return s.GetAppState()
}

// CreateLibrary creates a new library under ~/.folio/libraries/ or a chosen directory and activates it.
func (s *FolioService) CreateLibrary(name string, useCustomDir bool) (AppStateDTO, error) {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return AppStateDTO{}, errors.New("library name cannot be empty")
	}

	var targetDir string
	if useCustomDir {
		chosen, err := s.pickDirectory("Choose Library Folder")
		if err != nil {
			return AppStateDTO{}, err
		}
		if chosen == "" {
			return s.GetAppState()
		}
		targetDir = chosen
	} else {
		targetDir = resolveUniqueLibraryDir(filepath.Join(s.mgr.AppDir(), "libraries"), trimmed)
	}

	if _, err := s.mgr.CreateLibrary(s.opCtx(), targetDir, trimmed); err != nil {
		return AppStateDTO{}, err
	}
	s.emitEvent(eventStateChanged, s.activeLibraryUUID())
	return s.GetAppState()
}

// OpenLibraryDialog opens a native folder picker to open an existing library directory.
func (s *FolioService) OpenLibraryDialog() (AppStateDTO, error) {
	chosen, err := s.pickDirectory("Open Folio Library Folder")
	if err != nil {
		return AppStateDTO{}, err
	}
	if chosen == "" {
		return s.GetAppState()
	}
	if _, err := s.mgr.SwitchLibrary(s.opCtx(), chosen); err != nil {
		return AppStateDTO{}, err
	}
	s.emitEvent(eventStateChanged, s.activeLibraryUUID())
	return s.GetAppState()
}

// AddRootDialog prompts for a folder, registers it as a library root, and starts scanning it.
func (s *FolioService) AddRootDialog() (AppStateDTO, error) {
	sess := s.mgr.ActiveSession()
	if sess == nil {
		return AppStateDTO{}, errors.New("no active library session")
	}

	chosen, err := s.pickDirectory("Add Photo Folder")
	if err != nil {
		return AppStateDTO{}, err
	}
	if chosen == "" {
		return s.GetAppState()
	}

	root, err := sess.AddRoot(s.opCtx(), chosen, filepath.Base(filepath.Clean(chosen)))
	if err != nil {
		return AppStateDTO{}, err
	}
	s.emitEvent(eventStateChanged, sess.Meta.UUID)

	if err := s.startScan(sess, []int64{root.ID}); err != nil {
		return AppStateDTO{}, err
	}
	return s.GetAppState()
}

// RelocateRootDialog prompts for a new directory path for rootID and starts rescanning it.
func (s *FolioService) RelocateRootDialog(rootID int64) (AppStateDTO, error) {
	sess := s.mgr.ActiveSession()
	if sess == nil {
		return AppStateDTO{}, errors.New("no active library session")
	}

	chosen, err := s.pickDirectory("Relocate Photo Folder")
	if err != nil {
		return AppStateDTO{}, err
	}
	if chosen == "" {
		return s.GetAppState()
	}

	if _, err := sess.RelocateRoot(s.opCtx(), rootID, chosen); err != nil {
		return AppStateDTO{}, err
	}
	s.emitEvent(eventStateChanged, sess.Meta.UUID)

	if err := s.startScan(sess, []int64{rootID}); err != nil {
		return AppStateDTO{}, err
	}
	return s.GetAppState()
}

// RemoveRoot deletes rootID and its catalog entries from SQLite without touching files on disk.
func (s *FolioService) RemoveRoot(rootID int64) (AppStateDTO, error) {
	sess := s.mgr.ActiveSession()
	if sess == nil {
		return AppStateDTO{}, errors.New("no active library session")
	}
	if err := sess.RemoveRoot(s.opCtx(), rootID); err != nil {
		return AppStateDTO{}, err
	}
	s.emitEvent(eventStateChanged, sess.Meta.UUID)
	return s.GetAppState()
}

// TriggerScan starts an asynchronous scan and thumbnail pass for rootIDs (or all roots when empty).
func (s *FolioService) TriggerScan(rootIDs []int64) error {
	sess := s.mgr.ActiveSession()
	if sess == nil {
		return errors.New("no active library session")
	}
	return s.startScan(sess, rootIDs)
}

// PurgeThumbCache deletes cached thumbnails for the active library while preserving Time Machine exclusions.
func (s *FolioService) PurgeThumbCache() error {
	sess := s.mgr.ActiveSession()
	if sess == nil {
		return errors.New("no active library session")
	}
	if err := sess.AcquireJob(); err != nil {
		return err
	}
	defer sess.ReleaseJob()

	if err := media.NewThumbCache(sess.ThumbsDir).Purge(); err != nil {
		return err
	}
	s.emitEvent(eventStateChanged, sess.Meta.UUID)
	return nil
}

func (s *FolioService) startScan(sess *library.Session, rootIDs []int64) error {
	s.scanMu.Lock()
	if s.scanning[sess.Meta.UUID] {
		s.scanMu.Unlock()
		return nil
	}
	if err := sess.AcquireJob(); err != nil {
		s.scanMu.Unlock()
		return err
	}
	s.scanning[sess.Meta.UUID] = true
	s.scanMu.Unlock()

	copiedIDs := slices.Clone(rootIDs)
	s.emitEvent(eventStateChanged, sess.Meta.UUID)

	go func() {
		defer func() {
			s.scanMu.Lock()
			delete(s.scanning, sess.Meta.UUID)
			s.scanMu.Unlock()
			sess.ReleaseJob()
			s.emitEvent(eventStateChanged, sess.Meta.UUID)
		}()

		summary, err := s.runScanSync(s.opCtx(), sess, copiedIDs)
		if err != nil {
			summary.LibraryUUID = sess.Meta.UUID
			summary.Errors = append(summary.Errors, err.Error())
		}
		s.emitEvent(eventScanCompleted, summary)
	}()

	return nil
}

func (s *FolioService) runScanSync(ctx context.Context, sess *library.Session, rootIDs []int64) (ScanSummaryDTO, error) {
	report, err := sess.Scan(ctx, library.NewMediaProber(s.backend), library.ScanOptions{RootIDs: rootIDs})
	if err != nil {
		return ScanSummaryDTO{LibraryUUID: sess.Meta.UUID}, err
	}
	s.emitEvent(eventStateChanged, sess.Meta.UUID)

	cache := media.NewThumbCache(sess.ThumbsDir)
	for _, updatedUUID := range report.UpdatedUUIDs {
		if invErr := cache.InvalidateAsset(updatedUUID); invErr != nil {
			report.Errors = append(report.Errors, fmt.Sprintf("invalidate thumb %s: %v", updatedUUID, invErr))
		}
	}

	rows, err := sess.Store.Queries().ListOnlineAssetsWithRootPath(ctx)
	if err != nil {
		return ScanSummaryDTO{LibraryUUID: sess.Meta.UUID}, fmt.Errorf("list thumb candidates: %w", err)
	}

	var scopeSet map[int64]struct{}
	if len(rootIDs) > 0 {
		scopeSet = make(map[int64]struct{}, len(rootIDs))
		for _, id := range rootIDs {
			scopeSet[id] = struct{}{}
		}
	}

	jobs := make([]media.ThumbJob, 0, len(rows))
	for _, row := range rows {
		if scopeSet != nil {
			if _, ok := scopeSet[row.RootID]; !ok {
				continue
			}
		}
		relNative := filepath.FromSlash(row.RelPath)
		if !filepath.IsLocal(relNative) || relNative == "." {
			continue
		}
		if row.Thumbhash != "" && hasCachedGridThumb(cache, row.Uuid, row.Rev) {
			continue
		}
		jobs = append(jobs, media.ThumbJob{
			AssetID:    row.ID,
			SourcePath: filepath.Join(row.RootAbsPath, relNative),
			UUID:       row.Uuid,
			Rev:        row.Rev,
		})
	}

	pool := media.NewThumbPool(s.backend, cache, 0)
	generated := 0
	for start := 0; start < len(jobs); start += thumbBatchSize {
		if ctx.Err() != nil {
			break
		}
		end := min(start+thumbBatchSize, len(jobs))
		results, genErr := pool.Generate(ctx, jobs[start:end])
		if genErr != nil {
			report.Errors = append(report.Errors, genErr.Error())
		}

		now := time.Now().UnixNano()
		type hashUpdate struct {
			id   int64
			hash string
		}
		var hashUpdates []hashUpdate
		for _, res := range results {
			if res.Err != nil {
				report.Errors = append(report.Errors, fmt.Sprintf("thumb %s: %v", res.Job.UUID, res.Err))
				continue
			}
			generated++
			if res.Thumb.Thumbhash != "" {
				hashUpdates = append(hashUpdates, hashUpdate{id: res.Job.AssetID, hash: res.Thumb.Thumbhash})
			}
		}

		if len(hashUpdates) > 0 {
			if txErr := sess.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
				for _, u := range hashUpdates {
					if err := q.UpdateAssetThumbhash(txCtx, sqlcgen.UpdateAssetThumbhashParams{
						Thumbhash: u.hash,
						UpdatedAt: now,
						ID:        u.id,
					}); err != nil {
						return err
					}
				}
				return nil
			}); txErr != nil {
				report.Errors = append(report.Errors, fmt.Sprintf("persist thumbhashes: %v", txErr))
			} else {
				s.emitEvent(eventThumbsUpdated, sess.Meta.UUID)
			}
		}
	}

	if _, capErr := cache.EnforceCap(s.thumbCapBytes); capErr != nil {
		report.Errors = append(report.Errors, fmt.Sprintf("enforce thumb cap: %v", capErr))
	}

	return ScanSummaryDTO{
		LibraryUUID:     sess.Meta.UUID,
		OnlineRoots:     report.OnlineRoots,
		OfflineRoots:    report.OfflineRoots,
		NewAssets:       report.NewAssets,
		Relinked:        report.Relinked,
		Updated:         report.Updated,
		Touched:         report.Touched,
		Missing:         report.Missing,
		ThumbsGenerated: generated,
		Errors:          report.Errors,
	}, nil
}

func hasCachedGridThumb(cache *media.ThumbCache, uuid string, rev int64) bool {
	for _, alpha := range []bool{false, true} {
		p, _, err := cache.GridPath(uuid, rev, alpha)
		if err != nil {
			continue
		}
		if info, err := os.Stat(p); err == nil && !info.IsDir() {
			return true
		}
	}
	return false
}

func (s *FolioService) pickDirectory(title string) (string, error) {
	if s.app == nil {
		return "", errors.New("application dialog unavailable")
	}
	dlg := s.app.Dialog.OpenFile().
		SetTitle(title).
		CanChooseDirectories(true).
		CanChooseFiles(false).
		CanCreateDirectories(true)
	if win := s.app.Window.Current(); win != nil {
		dlg.AttachToWindow(win)
	}
	return dlg.PromptForSingleSelection()
}

func (s *FolioService) emitEvent(name string, payload any) {
	if s.app == nil {
		return
	}
	s.app.Event.Emit(name, payload)
}

func (s *FolioService) activeLibraryUUID() string {
	if sess := s.mgr.ActiveSession(); sess != nil {
		return sess.Meta.UUID
	}
	return ""
}

func (s *FolioService) opCtx() context.Context {
	if s.runCtx != nil {
		return s.runCtx
	}
	return context.Background()
}

func resolveUniqueLibraryDir(librariesDir, name string) string {
	slug := sanitizeSlug(name)
	candidate := filepath.Join(librariesDir, slug)
	if _, err := os.Stat(candidate); errors.Is(err, os.ErrNotExist) {
		return candidate
	}
	short := uuid.NewString()[:8]
	return filepath.Join(librariesDir, slug+"-"+short)
}

func sanitizeSlug(name string) string {
	var b strings.Builder
	prevDash := false
	for _, r := range strings.ToLower(strings.TrimSpace(name)) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prevDash = false
		} else if !prevDash && b.Len() > 0 {
			b.WriteByte('-')
			prevDash = true
		}
	}
	slug := strings.Trim(b.String(), "-")
	if slug == "" {
		return "library"
	}
	return slug
}

func mergeWarnings(groups ...[]string) []string {
	seen := make(map[string]struct{})
	out := make([]string, 0)
	for _, group := range groups {
		for _, w := range group {
			if w == "" {
				continue
			}
			if _, ok := seen[w]; ok {
				continue
			}
			seen[w] = struct{}{}
			out = append(out, w)
		}
	}
	return out
}
