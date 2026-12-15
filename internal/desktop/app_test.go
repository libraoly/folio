package desktop

import (
	"testing"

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
