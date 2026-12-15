package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"folio/internal/library"
	"folio/internal/store/sqlcgen"

	"github.com/google/uuid"
	"github.com/wailsapp/wails/v3/pkg/application"
)

const shutdownWaitTimeout = 10 * time.Second

const (
	eventStateChanged       = "folio:state-changed"
	eventScanBatch          = "folio:scan-batch"
	eventScanCompleted      = "folio:scan-completed"
	eventPrewarmChanged     = "folio:prewarm-changed"
	eventThumbhashesUpdated = "folio:thumbhashes-updated"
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
	Scanning     bool   `json:"scanning"`
	Prewarming   bool   `json:"prewarming"`
}

// ScanProgressDTO describes active catalog scanning progress.
type ScanProgressDTO struct {
	Active  bool `json:"active"`
	Scanned int  `json:"scanned"`
	Total   int  `json:"total"`
}

// PrewarmProgressDTO describes background thumbnail prewarming progress.
type PrewarmProgressDTO struct {
	Active    bool `json:"active"`
	Completed int  `json:"completed"`
	Total     int  `json:"total"`
}

// AppStateDTO captures active library state, registered folders, and warnings.
type AppStateDTO struct {
	ActiveLibrary LibraryDTO         `json:"activeLibrary"`
	Libraries     []LibraryDTO       `json:"libraries"`
	Roots         []RootDTO          `json:"roots"`
	TotalOnline   int64              `json:"totalOnline"`
	TotalMissing  int64              `json:"totalMissing"`
	Warnings      []string           `json:"warnings"`
	Scanning      bool               `json:"scanning"`
	ScanProgress  ScanProgressDTO    `json:"scanProgress"`
	Prewarm       PrewarmProgressDTO `json:"prewarm"`
}

// RootCountDTO carries updated counts for a folder after a streaming scan commit.
type RootCountDTO struct {
	RootID       int64  `json:"rootId"`
	Status       string `json:"status"`
	OnlineCount  int64  `json:"onlineCount"`
	MissingCount int64  `json:"missingCount"`
}

// ScanBatchDTO carries an incremental batch committed during streaming scan.
type ScanBatchDTO struct {
	LibraryUUID  string         `json:"libraryUuid"`
	Assets       []AssetDTO     `json:"assets"`
	MissingIDs   []int64        `json:"missingIds"`
	Scanned      int            `json:"scanned"`
	Total        int            `json:"total"`
	Roots        []RootCountDTO `json:"roots"`
	TotalOnline  int64          `json:"totalOnline"`
	TotalMissing int64          `json:"totalMissing"`
}

// PrewarmStateDTO describes active low-priority background thumbnail prewarming.
type PrewarmStateDTO struct {
	LibraryUUID string  `json:"libraryUuid"`
	Active      bool    `json:"active"`
	Completed   int     `json:"completed"`
	Total       int     `json:"total"`
	RootIDs     []int64 `json:"rootIds"`
}

// ThumbhashUpdateDTO carries an updated base64 ThumbHash for a single asset.
type ThumbhashUpdateDTO struct {
	ID        int64  `json:"id"`
	Thumbhash string `json:"thumbhash"`
}

// ThumbhashBatchDTO carries a batch of persisted ThumbHashes for a library.
type ThumbhashBatchDTO struct {
	LibraryUUID string               `json:"libraryUuid"`
	Updates     []ThumbhashUpdateDTO `json:"updates"`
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

// ScanSummaryDTO summarizes a completed or canceled catalog scan pass.
type ScanSummaryDTO struct {
	LibraryUUID  string   `json:"libraryUuid"`
	OnlineRoots  int      `json:"onlineRoots"`
	OfflineRoots int      `json:"offlineRoots"`
	NewAssets    int      `json:"newAssets"`
	Relinked     int      `json:"relinked"`
	Updated      int      `json:"updated"`
	Touched      int      `json:"touched"`
	Missing      int      `json:"missing"`
	Canceled     bool     `json:"canceled"`
	Errors       []string `json:"errors"`
}

// FolioService exposes library management, folder roots, scanning, and asset browsing to the UI.
type FolioService struct {
	mgr    *library.Manager
	app    *application.App
	picker *directoryPicker
	runCtx context.Context
}

// NewFolioService constructs a desktop service wired to mgr.
func NewFolioService(mgr *library.Manager) *FolioService {
	s := &FolioService{mgr: mgr}
	if mgr != nil {
		mgr.SetSessionHooks(library.SessionHooks{
			OnStateChanged: func(libraryUUID string) {
				s.emitEvent(eventStateChanged, libraryUUID)
			},
			OnScanBatch: func(batch library.ScanBatchEvent) {
				s.emitEvent(eventScanBatch, toScanBatchDTO(batch))
			},
			OnScanCompleted: func(summary library.ScanSummary) {
				s.emitEvent(eventScanCompleted, toScanSummaryDTO(summary))
			},
			OnPrewarmChanged: func(st library.ThumbPrewarmState) {
				s.emitEvent(eventPrewarmChanged, toPrewarmStateDTO(st))
			},
			OnThumbhashesUpdated: func(batch library.ThumbhashBatchEvent) {
				s.emitEvent(eventThumbhashesUpdated, toThumbhashBatchDTO(batch))
			},
		})
	}
	return s
}

func toScanBatchDTO(batch library.ScanBatchEvent) ScanBatchDTO {
	assets := make([]AssetDTO, 0, len(batch.Assets))
	for _, a := range batch.Assets {
		assets = append(assets, assetToDTO(batch.LibraryUUID, a))
	}
	roots := make([]RootCountDTO, 0, len(batch.Roots))
	for _, r := range batch.Roots {
		roots = append(roots, RootCountDTO{
			RootID:       r.RootID,
			Status:       r.Status,
			OnlineCount:  r.OnlineCount,
			MissingCount: r.MissingCount,
		})
	}
	return ScanBatchDTO{
		LibraryUUID:  batch.LibraryUUID,
		Assets:       assets,
		MissingIDs:   batch.MissingIDs,
		Scanned:      batch.Scanned,
		Total:        batch.Total,
		Roots:        roots,
		TotalOnline:  batch.TotalOnline,
		TotalMissing: batch.TotalMissing,
	}
}

func toPrewarmStateDTO(st library.ThumbPrewarmState) PrewarmStateDTO {
	return PrewarmStateDTO{
		LibraryUUID: st.LibraryUUID,
		Active:      st.Active,
		Completed:   st.Completed,
		Total:       st.Total,
		RootIDs:     st.RootIDs,
	}
}

func toThumbhashBatchDTO(batch library.ThumbhashBatchEvent) ThumbhashBatchDTO {
	updates := make([]ThumbhashUpdateDTO, 0, len(batch.Updates))
	for _, u := range batch.Updates {
		updates = append(updates, ThumbhashUpdateDTO{
			ID:        u.AssetID,
			Thumbhash: u.Thumbhash,
		})
	}
	return ThumbhashBatchDTO{
		LibraryUUID: batch.LibraryUUID,
		Updates:     updates,
	}
}

func toScanSummaryDTO(summary library.ScanSummary) ScanSummaryDTO {
	return ScanSummaryDTO{
		LibraryUUID:  summary.LibraryUUID,
		OnlineRoots:  summary.OnlineRoots,
		OfflineRoots: summary.OfflineRoots,
		NewAssets:    summary.NewAssets,
		Relinked:     summary.Relinked,
		Updated:      summary.Updated,
		Touched:      summary.Touched,
		Missing:      summary.Missing,
		Canceled:     summary.Canceled,
		Errors:       summary.Errors,
	}
}

func (s *FolioService) setApp(app *application.App, win application.Window) {
	s.closePicker()
	s.app = app
	if app != nil {
		s.picker = newDirectoryPicker(app, win)
		s.picker.AttachLifecycle()
	}
}

func (s *FolioService) closePicker() {
	if s.picker != nil {
		s.picker.Close()
		s.picker = nil
	}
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
	s.closePicker()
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

	scanState := sess.ScanState()
	prewarmState := sess.PrewarmState()

	roots := make([]RootDTO, 0, len(rootRows))
	for _, row := range rootRows {
		isScanning := scanState.Active && (scanState.All || slices.Contains(scanState.RootIDs, row.ID))
		isPrewarming := prewarmState.Active && slices.Contains(prewarmState.RootIDs, row.ID)
		roots = append(roots, RootDTO{
			ID:           row.ID,
			AbsPath:      row.AbsPath,
			Label:        row.Label,
			Status:       row.Status,
			OnlineCount:  row.OnlineCount,
			MissingCount: row.MissingCount,
			LastScanAt:   row.LastScanAt.Int64,
			Scanning:     isScanning,
			Prewarming:   isPrewarming,
		})
	}

	warnings := mergeWarnings(s.mgr.AppWarnings(), sess.Warnings)

	return AppStateDTO{
		ActiveLibrary: activeLib,
		Libraries:     libs,
		Roots:         roots,
		TotalOnline:   totalOnline,
		TotalMissing:  totalMissing,
		Warnings:      warnings,
		Scanning:      scanState.Active,
		ScanProgress: ScanProgressDTO{
			Active:  scanState.Active,
			Scanned: scanState.Scanned,
			Total:   scanState.Total,
		},
		Prewarm: PrewarmProgressDTO{
			Active:    prewarmState.Active,
			Completed: prewarmState.Completed,
			Total:     prewarmState.Total,
		},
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
		out = append(out, assetToDTO(sess.Meta.UUID, a))
	}
	return out, nil
}

func assetToDTO(libUUID string, a sqlcgen.Asset) AssetDTO {
	return AssetDTO{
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
		ThumbURL:   fmt.Sprintf("/thumbs/%s/%s/%d/grid", libUUID, a.Uuid, a.Rev),
	}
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

	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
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

	if err := sess.EnqueueScan([]int64{rootID}); err != nil {
		return AppStateDTO{}, err
	}
	return s.GetAppState()
}

// RemoveRoot cancels any active scanning and thumbnail generation covering rootID
// and deletes rootID and its catalog entries from SQLite without touching files on disk.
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

// TriggerScan starts an asynchronous catalog scan for rootIDs (or all roots when empty).
func (s *FolioService) TriggerScan(rootIDs []int64) error {
	sess := s.mgr.ActiveSession()
	if sess == nil {
		return errors.New("no active library session")
	}
	return sess.EnqueueScan(rootIDs)
}

// PrewarmRootThumbs queues low-priority background thumbnail generation for all
// online photos in rootID.
func (s *FolioService) PrewarmRootThumbs(rootID int64) error {
	sess := s.mgr.ActiveSession()
	if sess == nil {
		return errors.New("no active library session")
	}
	return sess.PrewarmRootThumbs(s.opCtx(), rootID)
}

// CancelPrewarm cancels pending low-priority background thumbnail generation.
func (s *FolioService) CancelPrewarm() error {
	sess := s.mgr.ActiveSession()
	if sess == nil {
		return errors.New("no active library session")
	}
	sess.CancelPrewarm()
	return nil
}

// PurgeThumbCache deletes cached thumbnails for the active library while preserving Time Machine exclusions.
func (s *FolioService) PurgeThumbCache() error {
	sess := s.mgr.ActiveSession()
	if sess == nil {
		return errors.New("no active library session")
	}
	if err := sess.PurgeThumbCache(s.opCtx()); err != nil {
		return err
	}
	s.emitEvent(eventStateChanged, sess.Meta.UUID)
	return nil
}

func (s *FolioService) pickDirectory(title string) (string, error) {
	if s.picker == nil {
		return "", errors.New("application dialog unavailable")
	}
	return s.picker.Pick(s.opCtx(), title)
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
