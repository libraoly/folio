package desktop

import "github.com/wailsapp/wails/v3/pkg/application"

// Custom Wails event names emitted by the desktop runtime.
const (
	EventStateChanged       = "folio:state-changed"
	EventScanBatch          = "folio:scan-batch"
	EventScanCompleted      = "folio:scan-completed"
	EventPrewarmChanged     = "folio:prewarm-changed"
	EventThumbhashProgress  = "folio:thumbhash-progress"
	EventThumbhashesUpdated = "folio:thumbhashes-updated"
	EventExportProgress     = "folio:export-progress"
	EventExportCompleted    = "folio:export-completed"
	EventOpenSettings       = "folio:open-settings"
	EventMenuAction         = "folio:menu-action"
	EventFilesDropped       = "folio:files-dropped"
)

func init() {
	application.RegisterEvent[string](EventStateChanged)
	application.RegisterEvent[ScanBatchDTO](EventScanBatch)
	application.RegisterEvent[ScanSummaryDTO](EventScanCompleted)
	application.RegisterEvent[PrewarmStateDTO](EventPrewarmChanged)
	application.RegisterEvent[ThumbhashStateDTO](EventThumbhashProgress)
	application.RegisterEvent[ThumbhashBatchDTO](EventThumbhashesUpdated)
	application.RegisterEvent[ExportProgressDTO](EventExportProgress)
	application.RegisterEvent[ExportSummaryDTO](EventExportCompleted)
	application.RegisterEvent[string](EventOpenSettings)
	application.RegisterEvent[string](EventMenuAction)
	application.RegisterEvent[[]string](EventFilesDropped)
}
