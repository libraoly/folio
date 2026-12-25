package export

import (
	"errors"
	"time"

	"folio/internal/media"
)

// CollisionPolicy controls how export handles existing files at the destination.
type CollisionPolicy string

const (
	CollisionSuffix    CollisionPolicy = "suffix"
	CollisionOverwrite CollisionPolicy = "overwrite"
	CollisionSkip      CollisionPolicy = "skip"
)

var (
	ErrUnsupportedFormat      = errors.New("unsupported export format")
	ErrInvalidQuality         = errors.New("invalid export quality")
	ErrInvalidMaxEdge         = errors.New("invalid max long-edge dimension")
	ErrInvalidTemplate        = errors.New("invalid filename template")
	ErrInvalidDestination     = errors.New("invalid export destination")
	ErrDestinationNotWritable = errors.New("export destination is not writable")
	ErrNoExportableAssets     = errors.New("no online photos available to export")
)

// Options configures a batch or single-asset export run.
type Options struct {
	Format           media.Format
	Quality          int
	MaxEdge          int
	FilenameTemplate string
	CollisionPolicy  CollisionPolicy
	DestinationDir   string
}

// Item describes one resolved source photo inside an export batch.
type Item struct {
	AssetID         int64
	UUID            string
	RootID          int64
	SourcePath      string
	Filename        string
	Title           string
	Width           int
	Height          int
	CapturedAt      *time.Time
	CollectionTitle string
	Index           int
	Total           int
}

// ItemFailure records a single asset export failure without aborting the batch.
type ItemFailure struct {
	AssetID  int64
	Filename string
	Reason   string
}

// Progress describes live export execution state for UI and Activity monitoring.
type Progress struct {
	JobID           string
	LibraryUUID     string
	Active          bool
	Label           string
	DestinationDir  string
	Completed       int
	Succeeded       int
	Skipped         int
	Failed          int
	Total           int
	QueuedJobs      int
	CurrentFilename string
}

// Summary reports the final outcome of a finished or canceled export job.
type Summary struct {
	JobID          string
	LibraryUUID    string
	Label          string
	DestinationDir string
	Format         media.Format
	Total          int
	Succeeded      int
	Skipped        int
	Failed         int
	MissingSkipped int
	Canceled       bool
	Failures       []ItemFailure
}
