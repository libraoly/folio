package desktop

import "github.com/wailsapp/wails/v3/pkg/application"

// Custom Wails event names emitted by the desktop runtime.
const (
	EventStateChanged       = "folio:state-changed"
	EventScanBatch          = "folio:scan-batch"
	EventScanCompleted      = "folio:scan-completed"
	EventPrewarmChanged     = "folio:prewarm-changed"
	EventThumbhashesUpdated = "folio:thumbhashes-updated"
)

func init() {
	application.RegisterEvent[string](EventStateChanged)
	application.RegisterEvent[ScanBatchDTO](EventScanBatch)
	application.RegisterEvent[ScanSummaryDTO](EventScanCompleted)
	application.RegisterEvent[PrewarmStateDTO](EventPrewarmChanged)
	application.RegisterEvent[ThumbhashBatchDTO](EventThumbhashesUpdated)
}
