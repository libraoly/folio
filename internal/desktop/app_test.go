package desktop

import (
	"bytes"
	"log/slog"
	"slices"
	"strings"
	"testing"

	"folio/internal/library"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestMainWindowOptions(t *testing.T) {
	opts := mainWindowOptions()

	if opts.Frameless {
		t.Fatalf("Frameless = true, want false to preserve native OS frame")
	}
	if opts.Mac.InvisibleTitleBarHeight != 0 {
		t.Fatalf("Mac.InvisibleTitleBarHeight = %d, want 0 so CSS --wails-draggable controls drag regions", opts.Mac.InvisibleTitleBarHeight)
	}
	if opts.Mac.Backdrop != application.MacBackdropNormal {
		t.Fatalf("Mac.Backdrop = %v, want MacBackdropNormal", opts.Mac.Backdrop)
	}

	tb := opts.Mac.TitleBar
	if !tb.AppearsTransparent {
		t.Fatal("Mac.TitleBar.AppearsTransparent = false, want true")
	}
	if tb.Hide {
		t.Fatal("Mac.TitleBar.Hide = true, want false")
	}
	if !tb.HideTitle {
		t.Fatal("Mac.TitleBar.HideTitle = false, want true")
	}
	if !tb.FullSizeContent {
		t.Fatal("Mac.TitleBar.FullSizeContent = false, want true")
	}
	if !tb.UseToolbar {
		t.Fatal("Mac.TitleBar.UseToolbar = false, want true")
	}
	if !tb.HideToolbarSeparator {
		t.Fatal("Mac.TitleBar.HideToolbarSeparator = false, want true")
	}
	if tb.ToolbarStyle != application.MacToolbarStyleUnifiedCompact {
		t.Fatalf("Mac.TitleBar.ToolbarStyle = %v, want MacToolbarStyleUnifiedCompact", tb.ToolbarStyle)
	}
}

func TestScanSummaryDTOAndLogging(t *testing.T) {
	summary := library.ScanSummary{
		LibraryUUID:           "lib-uuid",
		OnlineRoots:           1,
		NewAssets:             3,
		UnreadableFiles:       2,
		UnreadableSampleNames: []string{"bad_1.png", "bad_2.jpg"},
		UnreadableDetails:     []string{"probe: read image properties for /tmp/bad_1.png: ImageIO returned nil"},
		Errors:                []string{"hash /tmp/locked.jpg: permission denied"},
	}

	dto := toScanSummaryDTO(summary)
	if dto.UnreadableFiles != 2 {
		t.Fatalf("dto.UnreadableFiles = %d, want 2", dto.UnreadableFiles)
	}
	if !slices.Equal(dto.UnreadableSampleNames, []string{"bad_1.png", "bad_2.jpg"}) {
		t.Fatalf("dto.UnreadableSampleNames = %v", dto.UnreadableSampleNames)
	}
	if !slices.Equal(dto.Errors, []string{"Permission denied reading “locked.jpg”."}) {
		t.Fatalf("dto.Errors = %v, want sanitized error", dto.Errors)
	}

	var logBuf bytes.Buffer
	rt := &Runtime{
		logger: slog.New(slog.NewTextHandler(&logBuf, nil)),
	}

	rt.logScanSummary(library.ScanSummary{
		LibraryUUID:       "lib-uuid",
		Canceled:          true,
		UnreadableFiles:   1,
		UnreadableDetails: []string{"should-not-log"},
		Errors:            []string{"should-not-log-err"},
	})
	if logBuf.Len() != 0 {
		t.Fatalf("expected canceled scan not to log, got %q", logBuf.String())
	}

	rt.logScanSummary(summary)
	logged := logBuf.String()
	if !strings.Contains(logged, "catalog scan completed with errors") ||
		!strings.Contains(logged, "hash /tmp/locked.jpg: permission denied") {
		t.Fatalf("expected scan errors in log output, got %q", logged)
	}
	if !strings.Contains(logged, "catalog scan encountered unreadable files") ||
		!strings.Contains(logged, "/tmp/bad_1.png") {
		t.Fatalf("expected unreadable details in log output, got %q", logged)
	}
}
