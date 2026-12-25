package library

import (
	"context"
	"database/sql"
	"errors"
	"image"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"folio/internal/export"
	"folio/internal/media"
	"folio/internal/store"

	"github.com/google/uuid"
)

const (
	exportProgressEmitInterval = 100 * time.Millisecond
	maxExportFailureSamples    = 20
)

// ExportRequest specifies the target assets or collection and encoding options for an export run.
type ExportRequest struct {
	AssetIDs     []int64
	CollectionID int64
	Label        string
	Options      export.Options
}

// ExportConflictCheckRequest describes an export target and destination to preflight for collisions.
type ExportConflictCheckRequest struct {
	AssetIDs         []int64
	CollectionID     int64
	Format           media.Format
	FilenameTemplate string
	DestinationDir   string
}

// ExportConflictCheckResult reports how many destination files already exist and sample filenames.
type ExportConflictCheckResult struct {
	ConflictCount int
	SampleNames   []string
}

type preparedExportJob struct {
	jobID          string
	label          string
	opts           export.Options
	items          []export.Item
	logo           *image.NRGBA
	logoCache      *export.ScaledLogoCache
	missingSkipped int
}

type activeExportJob struct {
	jobID           string
	label           string
	destinationDir  string
	format          media.Format
	total           int
	missingSkipped  int
	ctx             context.Context
	cancel          context.CancelFunc
	canceled        bool
	mu              sync.Mutex
	completed       int
	succeeded       int
	skipped         int
	failed          int
	currentFilename string
	failures        []export.ItemFailure
	lastEmit        time.Time
}

type exportQueue struct {
	sess     *Session
	backend  media.Backend
	getHooks func() SessionHooks

	mu       sync.Mutex
	running  bool
	stopping bool
	idleCh   chan struct{}
	active   *activeExportJob
	pending  []*preparedExportJob
}

func newExportQueue(sess *Session, backend media.Backend, getHooks func() SessionHooks) *exportQueue {
	if backend == nil {
		backend = media.NewBackend()
	}
	idleCh := make(chan struct{})
	close(idleCh)
	return &exportQueue{
		sess:     sess,
		backend:  backend,
		getHooks: getHooks,
		idleCh:   idleCh,
	}
}

func (q *exportQueue) hooks() SessionHooks {
	if q.getHooks == nil {
		return SessionHooks{}
	}
	return q.getHooks()
}

func (q *exportQueue) emitProgress(p export.Progress) {
	if fn := q.hooks().OnExportProgress; fn != nil {
		fn(p)
	}
}

func (q *exportQueue) emitCompleted(s export.Summary) {
	if fn := q.hooks().OnExportCompleted; fn != nil {
		fn(s)
	}
}

func (q *exportQueue) enqueue(ctx context.Context, req ExportRequest) (export.Progress, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return export.Progress{}, err
	}

	opts, err := export.ValidateOptions(req.Options, q.backend.SupportedFormats())
	if err != nil {
		return export.Progress{}, err
	}
	if err := export.CheckDestinationWritable(opts.DestinationDir); err != nil {
		return export.Progress{}, err
	}

	job, err := q.prepareJob(ctx, req, opts)
	if err != nil {
		return export.Progress{}, err
	}

	var emitQueuedProgress *export.Progress
	q.mu.Lock()
	if q.stopping {
		q.mu.Unlock()
		return export.Progress{}, errors.New("library session is closing")
	}
	if !q.running {
		if err := q.sess.AcquireJob(); err != nil {
			q.mu.Unlock()
			return export.Progress{}, err
		}
		q.running = true
		q.idleCh = make(chan struct{})
		q.pending = append(q.pending, job)
		q.startLoop()
	} else {
		q.pending = append(q.pending, job)
		p := q.progressLocked()
		emitQueuedProgress = &p
	}

	progress := q.progressLocked()
	if !progress.Active {
		progress = export.Progress{
			JobID:          job.jobID,
			LibraryUUID:    q.sess.Meta.UUID,
			Active:         true,
			Label:          job.label,
			DestinationDir: job.opts.DestinationDir,
			Total:          len(job.items),
			QueuedJobs:     max(0, len(q.pending)-1),
		}
	}
	q.mu.Unlock()

	if emitQueuedProgress != nil && emitQueuedProgress.Active {
		q.emitProgress(*emitQueuedProgress)
	}

	return progress, nil
}

func (q *exportQueue) startLoop() {
	// #nosec G118 -- exportQueue outlives the initiating RPC context and is canceled via CancelExport or Shutdown.
	go q.loop()
}

func (q *exportQueue) loadExportItems(ctx context.Context, assetIDs []int64, collectionID int64) (collectionTitle string, items []export.Item, missingSkipped int, err error) {
	if collectionID > 0 {
		col, colErr := q.sess.readQueries().GetCollectionByID(ctx, collectionID)
		if colErr != nil {
			if errors.Is(colErr, sql.ErrNoRows) {
				return "", nil, 0, ErrCollectionNotFound
			}
			return "", nil, 0, colErr
		}
		collectionTitle = col.Title
	}

	var rawRows []store.ExportAssetRow
	if len(assetIDs) > 0 {
		readSt := q.sess.ReadStore
		if readSt == nil {
			readSt = q.sess.Store
		}
		rows, rowsErr := readSt.ListExportAssetsByIDs(ctx, assetIDs)
		if rowsErr != nil {
			return "", nil, 0, rowsErr
		}
		rawRows = rows
	} else if collectionID > 0 {
		colRows, colRowsErr := q.sess.readQueries().ListCollectionExportAssets(ctx, collectionID)
		if colRowsErr != nil {
			return "", nil, 0, colRowsErr
		}
		rawRows = make([]store.ExportAssetRow, 0, len(colRows))
		for _, r := range colRows {
			rawRows = append(rawRows, store.ExportAssetRow{
				ID:                  r.ID,
				UUID:                r.Uuid,
				RootID:              r.RootID,
				RelPath:             r.RelPath,
				Filename:            r.Filename,
				Status:              r.Status,
				Title:               r.Title,
				Width:               r.Width,
				Height:              r.Height,
				CapturedAt:          r.CapturedAt,
				RootAbsPath:         r.RootAbsPath,
				RootStatus:          r.RootStatus,
				ExifMake:            r.ExifMake,
				ExifModel:           r.ExifModel,
				ExifLensModel:       r.ExifLensModel,
				ExifFocalLengthMM:   r.ExifFocalLengthMm,
				ExifFocalLength35MM: r.ExifFocalLength35mm,
				ExifAperture:        r.ExifAperture,
				ExifShutterSpeed:    r.ExifShutterSpeed,
				ExifISO:             r.ExifIso,
				ExifExposureBias:    r.ExifExposureBias,
				ExifCapturedAt:      r.ExifCapturedAt,
				OvMake:              r.OvMake,
				OvModel:             r.OvModel,
				OvLensModel:         r.OvLensModel,
				OvFocalLengthMM:     r.OvFocalLengthMm,
				OvFocalLength35MM:   r.OvFocalLength35mm,
				OvAperture:          r.OvAperture,
				OvShutterSpeed:      r.OvShutterSpeed,
				OvISO:               r.OvIso,
				OvExposureBias:      r.OvExposureBias,
				OvCapturedAt:        r.OvCapturedAt,
				OvClearedFields:     r.OvClearedFields,
			})
		}
	}

	items = make([]export.Item, 0, len(rawRows))
	for _, r := range rawRows {
		if r.Status != "online" || r.RootStatus != "online" {
			missingSkipped++
			continue
		}
		relNative := filepath.FromSlash(r.RelPath)
		if !filepath.IsLocal(relNative) || relNative == "." {
			missingSkipped++
			continue
		}
		var captured *time.Time
		if r.CapturedAt.Valid {
			t := time.Unix(0, r.CapturedAt.Int64).In(time.Local)
			captured = &t
		}
		items = append(items, export.Item{
			AssetID:         r.ID,
			UUID:            r.UUID,
			RootID:          r.RootID,
			SourcePath:      filepath.Join(r.RootAbsPath, relNative),
			Filename:        r.Filename,
			Title:           r.Title,
			Width:           int(r.Width),
			Height:          int(r.Height),
			CapturedAt:      captured,
			Exif:            resolveEffectiveExportExifFromRow(r),
			CollectionTitle: collectionTitle,
		})
	}
	total := len(items)
	for i := range items {
		items[i].Index = i + 1
		items[i].Total = total
	}
	return collectionTitle, items, missingSkipped, nil
}

func (q *exportQueue) prepareJob(ctx context.Context, req ExportRequest, opts export.Options) (*preparedExportJob, error) {
	collectionTitle, items, missingSkipped, err := q.loadExportItems(ctx, req.AssetIDs, req.CollectionID)
	if err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, export.ErrNoExportableAssets
	}

	var preloadedLogo *image.NRGBA
	if opts.Watermark.Mode == export.WatermarkLogo {
		var logoErr error
		preloadedLogo, logoErr = export.DecodeWatermarkLogo(ctx, q.backend, opts.Watermark.LogoPath, 4096)
		if logoErr != nil {
			return nil, logoErr
		}
	}

	total := len(items)
	label := strings.TrimSpace(req.Label)
	if label == "" {
		switch {
		case collectionTitle != "" && len(req.AssetIDs) == 0:
			label = "Exporting " + collectionTitle
		case total == 1:
			label = "Exporting 1 photo"
		default:
			label = "Exporting " + strconv.Itoa(total) + " photos"
		}
	}

	return &preparedExportJob{
		jobID:          uuid.NewString(),
		label:          label,
		opts:           opts,
		items:          items,
		logo:           preloadedLogo,
		logoCache:      export.NewScaledLogoCache(preloadedLogo),
		missingSkipped: missingSkipped,
	}, nil
}

func (q *exportQueue) loop() {
	defer q.sess.ReleaseJob()

	for {
		q.mu.Lock()
		if q.stopping || len(q.pending) == 0 {
			q.active = nil
			q.running = false
			close(q.idleCh)
			stopping := q.stopping
			q.mu.Unlock()
			if !stopping {
				q.emitProgress(export.Progress{LibraryUUID: q.sess.Meta.UUID})
			}
			return
		}

		job := q.pending[0]
		q.pending[0] = nil
		q.pending = q.pending[1:]
		if len(q.pending) == 0 {
			q.pending = nil
		}

		jobCtx, jobCancel := context.WithCancel(context.Background())
		act := &activeExportJob{
			jobID:          job.jobID,
			label:          job.label,
			destinationDir: job.opts.DestinationDir,
			format:         job.opts.Format,
			total:          len(job.items),
			missingSkipped: job.missingSkipped,
			ctx:            jobCtx,
			cancel:         jobCancel,
			lastEmit:       time.Now(),
		}
		q.active = act
		startProgress := q.progressLocked()
		q.mu.Unlock()

		q.emitProgress(startProgress)

		summary := q.runJob(job, act)

		jobCancel()

		q.mu.Lock()
		stopping := q.stopping
		canceled := act.canceled || stopping
		q.active = nil
		q.mu.Unlock()

		summary.Canceled = canceled
		if !stopping {
			q.emitCompleted(summary)
		}
	}
}

func (q *exportQueue) runJob(job *preparedExportJob, act *activeExportJob) export.Summary {
	type plannedItem struct {
		item    export.Item
		dstPath string
	}

	claimed := make(map[string]struct{}, len(job.items))
	existingNames := export.ReadDirExistingLowerNames(job.opts.DestinationDir)
	planned := make([]plannedItem, 0, len(job.items))

	for _, item := range job.items {
		if act.ctx.Err() != nil {
			break
		}
		rendered, err := export.RenderFilename(job.opts.FilenameTemplate, item, job.opts.Format)
		if err != nil {
			act.recordFailure(item, err)
			continue
		}
		dstPath, skip, err := export.ResolveOutputPathWithExisting(job.opts.DestinationDir, rendered, claimed, existingNames, job.opts.CollisionPolicy)
		if err != nil {
			act.recordFailure(item, err)
			continue
		}
		if skip {
			act.recordSkip(item.Filename)
			continue
		}
		planned = append(planned, plannedItem{item: item, dstPath: dstPath})
	}

	if len(planned) > 0 && act.ctx.Err() == nil && q.sess.media != nil {
		// Limit concurrent heavy/WebP exports to avoid memory spikes on 50MP batches.
		heavyCap := 2
		if job.opts.Format == media.FormatWebP {
			heavyCap = 1
		}
		heavySem := make(chan struct{}, heavyCap)

		var wg sync.WaitGroup
		for _, p := range planned {
			if act.ctx.Err() != nil {
				break
			}
			wg.Add(1)
			item := p.item
			dstPath := p.dstPath
			pw, ph := export.ComputeScaledDimensions(item.Width, item.Height, job.opts.ScalePercent)
			isHeavy := job.opts.Format == media.FormatWebP || int64(pw)*int64(ph) > 16_000_000
			task := &exportTask{
				jobID: job.jobID,
				ctx:   act.ctx,
				run: func(taskCtx context.Context) error {
					if isHeavy {
						select {
						case heavySem <- struct{}{}:
							defer func() { <-heavySem }()
						case <-taskCtx.Done():
							return taskCtx.Err()
						}
					}
					_, err := export.ExportItemWithLogoCache(taskCtx, q.backend, item, dstPath, job.opts, job.logo, job.logoCache)
					return err
				},
				done: func(err error) {
					defer wg.Done()
					switch {
					case err == nil:
						act.recordSuccess(item.Filename)
					case errors.Is(err, context.Canceled), errors.Is(err, ErrRootUnavailable):
						// Cancellation stops cleanly without polluting Failures.
					default:
						act.recordFailure(item, err)
					}
					if p, ok := q.snapshotThrottledProgress(act); ok {
						q.emitProgress(p)
					}
				},
			}
			if !q.sess.media.enqueueExportTask(task) {
				wg.Done()
				break
			}
		}
		wg.Wait()
	}

	act.mu.Lock()
	defer act.mu.Unlock()
	return export.Summary{
		JobID:          act.jobID,
		LibraryUUID:    q.sess.Meta.UUID,
		Label:          act.label,
		DestinationDir: act.destinationDir,
		Format:         act.format,
		Total:          act.total,
		Succeeded:      act.succeeded,
		Skipped:        act.skipped,
		Failed:         act.failed,
		MissingSkipped: act.missingSkipped,
		Failures:       slices.Clone(act.failures),
	}
}

func (a *activeExportJob) recordSuccess(filename string) {
	a.mu.Lock()
	a.completed++
	a.succeeded++
	a.currentFilename = filename
	a.mu.Unlock()
}

func (a *activeExportJob) recordSkip(filename string) {
	a.mu.Lock()
	a.completed++
	a.skipped++
	a.currentFilename = filename
	a.mu.Unlock()
}

func (a *activeExportJob) recordFailure(item export.Item, err error) {
	a.mu.Lock()
	a.completed++
	a.failed++
	a.currentFilename = item.Filename
	if len(a.failures) < maxExportFailureSamples {
		a.failures = append(a.failures, export.ItemFailure{
			AssetID:  item.AssetID,
			Filename: item.Filename,
			Reason:   err.Error(),
		})
	}
	a.mu.Unlock()
}

func (q *exportQueue) snapshotThrottledProgress(act *activeExportJob) (export.Progress, bool) {
	q.mu.Lock()
	defer q.mu.Unlock()
	if q.stopping || q.active != act {
		return export.Progress{}, false
	}
	act.mu.Lock()
	now := time.Now()
	if now.Sub(act.lastEmit) < exportProgressEmitInterval && act.completed < act.total {
		act.mu.Unlock()
		return export.Progress{}, false
	}
	act.lastEmit = now
	act.mu.Unlock()
	return q.progressLocked(), true
}

func (q *exportQueue) progressLocked() export.Progress {
	if q.active == nil {
		return export.Progress{LibraryUUID: q.sess.Meta.UUID}
	}
	act := q.active
	act.mu.Lock()
	p := export.Progress{
		JobID:           act.jobID,
		LibraryUUID:     q.sess.Meta.UUID,
		Active:          true,
		Label:           act.label,
		DestinationDir:  act.destinationDir,
		Completed:       act.completed,
		Succeeded:       act.succeeded,
		Skipped:         act.skipped,
		Failed:          act.failed,
		Total:           act.total,
		QueuedJobs:      len(q.pending),
		CurrentFilename: act.currentFilename,
	}
	act.mu.Unlock()
	return p
}

func (q *exportQueue) state() export.Progress {
	q.mu.Lock()
	defer q.mu.Unlock()
	return q.progressLocked()
}

func (q *exportQueue) cancel() {
	var jobID string
	var cancelFn context.CancelFunc

	q.mu.Lock()
	q.pending = nil
	if q.active != nil {
		q.active.canceled = true
		jobID = q.active.jobID
		cancelFn = q.active.cancel
	}
	q.mu.Unlock()

	if cancelFn != nil {
		cancelFn()
	}
	if jobID != "" && q.sess.media != nil {
		q.sess.media.dropExportTasks(jobID, context.Canceled)
	}
}

func (q *exportQueue) shutdown() {
	var jobID string
	var cancelFn context.CancelFunc

	q.mu.Lock()
	q.stopping = true
	q.pending = nil
	if q.active != nil {
		q.active.canceled = true
		jobID = q.active.jobID
		cancelFn = q.active.cancel
	}
	q.mu.Unlock()

	if cancelFn != nil {
		cancelFn()
	}
	if jobID != "" && q.sess.media != nil {
		q.sess.media.dropExportTasks(jobID, context.Canceled)
	}
}

func (q *exportQueue) waitIdle(ctx context.Context) error {
	q.mu.Lock()
	if !q.running {
		q.mu.Unlock()
		return nil
	}
	ch := q.idleCh
	q.mu.Unlock()

	select {
	case <-ch:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// SupportedExportFormats returns the output formats supported by this platform backend.
func (s *Session) SupportedExportFormats() []media.Format {
	if s.backend == nil {
		return nil
	}
	return slices.Clone(s.backend.SupportedFormats())
}

// CheckExportConflicts inspects destinationDir for existing files that match the resolved export filenames.
func (s *Session) CheckExportConflicts(ctx context.Context, req ExportConflictCheckRequest) (ExportConflictCheckResult, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return ExportConflictCheckResult{}, err
	}
	if s.exports == nil {
		return ExportConflictCheckResult{}, errors.New("export queue unavailable")
	}

	normFmt, ok := media.ParseFormat(string(req.Format))
	if !ok || !slices.Contains(s.SupportedExportFormats(), normFmt) {
		return ExportConflictCheckResult{}, export.ErrUnsupportedFormat
	}
	if err := export.ValidateTemplate(req.FilenameTemplate); err != nil {
		return ExportConflictCheckResult{}, err
	}

	dest := strings.TrimSpace(req.DestinationDir)
	if dest == "" {
		return ExportConflictCheckResult{}, export.ErrInvalidDestination
	}
	absDest, err := filepath.Abs(dest)
	if err != nil {
		return ExportConflictCheckResult{}, export.ErrInvalidDestination
	}
	cleanDest := filepath.Clean(absDest)
	if err := export.CheckDestinationWritable(cleanDest); err != nil {
		return ExportConflictCheckResult{}, err
	}

	if err := s.AcquireJob(); err != nil {
		return ExportConflictCheckResult{}, err
	}
	defer s.ReleaseJob()

	_, items, _, err := s.exports.loadExportItems(ctx, req.AssetIDs, req.CollectionID)
	if err != nil {
		return ExportConflictCheckResult{}, err
	}
	if len(items) == 0 {
		return ExportConflictCheckResult{}, export.ErrNoExportableAssets
	}

	const maxConflictSamples = 5
	seen := make(map[string]struct{}, len(items))
	existingNames := export.ReadDirExistingLowerNames(cleanDest)
	var res ExportConflictCheckResult

	for _, item := range items {
		if err := ctx.Err(); err != nil {
			return ExportConflictCheckResult{}, err
		}
		rendered, renderErr := export.RenderFilename(req.FilenameTemplate, item, normFmt)
		if renderErr != nil {
			return ExportConflictCheckResult{}, renderErr
		}
		lowerName := strings.ToLower(rendered)
		if _, dup := seen[lowerName]; dup {
			continue
		}
		seen[lowerName] = struct{}{}

		if existingNames != nil {
			if _, hit := existingNames[lowerName]; !hit {
				continue
			}
		}
		dstPath := filepath.Join(cleanDest, rendered)
		_, statErr := os.Lstat(dstPath)
		if statErr == nil {
			res.ConflictCount++
			if len(res.SampleNames) < maxConflictSamples {
				res.SampleNames = append(res.SampleNames, rendered)
			}
			continue
		}
		if !errors.Is(statErr, os.ErrNotExist) {
			return ExportConflictCheckResult{}, statErr
		}
	}

	return res, nil
}

// StartExport validates and enqueues a multi-format export job on this session.
func (s *Session) StartExport(ctx context.Context, req ExportRequest) (export.Progress, error) {
	if s.exports == nil {
		return export.Progress{}, errors.New("export queue unavailable")
	}
	return s.exports.enqueue(ctx, req)
}

// CancelExport cancels the active export job and clears any queued export jobs.
func (s *Session) CancelExport() {
	if s.exports != nil {
		s.exports.cancel()
	}
}

// ExportState returns the current export progress snapshot for this session.
func (s *Session) ExportState() export.Progress {
	if s.exports == nil {
		return export.Progress{LibraryUUID: s.Meta.UUID}
	}
	return s.exports.state()
}
