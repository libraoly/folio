//go:build darwin

package native

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"time"

	"github.com/ebitengine/purego/objc"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

const (
	initialStandbyWarmupDelay = 1200 * time.Millisecond
	standbyReplenishDelay     = 800 * time.Millisecond
	themeRewarmDelay          = 500 * time.Millisecond
	nsModalResponseOK         = 1
)

type directoryPicker struct {
	app    *application.App
	window application.Window

	mu           sync.Mutex
	standby      objc.ID
	warmTimer    *time.Timer
	warmTimerSeq uint64
	gen          uint64
	closed       bool
	closedCh     chan struct{}
	unsubEvents  []func()

	createPanel   func() objc.ID
	releasePanel  func(objc.ID)
	presentPanel  func(panel objc.ID, message string, chooseFiles bool, onComplete func(chosen string))
	cancelPanel   func(objc.ID)
	dispatchAsync func(func())
	dispatchSync  func(func())
}

// NewDirectoryPicker creates a macOS NSOpenPanel directory picker backed by a pre-warmed standby panel.
func NewDirectoryPicker(app *application.App, win application.Window) DirectoryPicker {
	return newDirectoryPicker(app, win)
}

func newDirectoryPicker(app *application.App, win application.Window) *directoryPicker {
	p := &directoryPicker{
		app:           app,
		window:        win,
		closedCh:      make(chan struct{}),
		createPanel:   createRetainedOpenPanel,
		releasePanel:  releaseOpenPanel,
		cancelPanel:   cancelOpenPanel,
		dispatchAsync: application.InvokeAsync,
		dispatchSync:  application.InvokeSync,
	}
	p.presentPanel = p.presentOpenPanel
	return p
}

func cancelOpenPanel(panel objc.ID) {
	if panel != 0 {
		panel.Send(objcSel("cancel:"), objc.ID(0))
	}
}

func createRetainedOpenPanel() objc.ID {
	loadCocoaFrameworks()
	panel := objcClass("NSOpenPanel").Send(objcSel("openPanel"))
	if panel != 0 {
		panel.Send(objcSel("retain"))
	}
	return panel
}

func releaseOpenPanel(panel objc.ID) {
	if panel != 0 {
		panel.Send(objcSel("release"))
	}
}

func (p *directoryPicker) AttachLifecycle() {
	if p == nil || p.app == nil {
		return
	}

	var unsubs []func()
	if p.window != nil {
		var navOnce sync.Once
		unsubs = append(unsubs, p.window.OnWindowEvent(events.Mac.WebViewDidFinishNavigation, func(_ *application.WindowEvent) {
			navOnce.Do(func() {
				p.scheduleWarmup(initialStandbyWarmupDelay)
			})
		}))
	}

	if p.app.Event != nil {
		unsubs = append(unsubs, p.app.Event.OnApplicationEvent(events.Mac.ApplicationDidChangeTheme, func(_ *application.ApplicationEvent) {
			p.invalidateAndRewarm()
		}))
	}

	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		for _, unsub := range unsubs {
			if unsub != nil {
				unsub()
			}
		}
		return
	}
	p.unsubEvents = append(p.unsubEvents, unsubs...)
	p.mu.Unlock()
}

func (p *directoryPicker) scheduleWarmup(delay time.Duration) {
	if p == nil {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed || p.standby != 0 {
		return
	}
	p.scheduleWarmupLocked(delay)
}

func (p *directoryPicker) stopWarmTimerLocked() {
	if p.warmTimer != nil {
		p.warmTimer.Stop()
		p.warmTimer = nil
	}
	p.warmTimerSeq++
}

func (p *directoryPicker) scheduleWarmupLocked(delay time.Duration) {
	p.stopWarmTimerLocked()
	timerSeq := p.warmTimerSeq
	gen := p.gen
	p.warmTimer = time.AfterFunc(delay, func() {
		p.warmStandby(timerSeq, gen)
	})
}

func (p *directoryPicker) warmStandby(expectedTimerSeq uint64, expectedGen uint64) {
	p.mu.Lock()
	if p.closed || p.standby != 0 || p.warmTimer == nil || p.warmTimerSeq != expectedTimerSeq || p.gen != expectedGen {
		p.mu.Unlock()
		return
	}
	p.warmTimer = nil
	p.mu.Unlock()

	if p.dispatchAsync == nil || p.createPanel == nil || p.releasePanel == nil {
		return
	}

	p.dispatchAsync(func() {
		p.mu.Lock()
		if p.closed || p.standby != 0 || p.gen != expectedGen {
			p.mu.Unlock()
			return
		}
		p.mu.Unlock()

		panel := p.createPanel()
		if panel == 0 {
			return
		}

		p.mu.Lock()
		if p.closed || p.standby != 0 || p.gen != expectedGen {
			p.mu.Unlock()
			p.releasePanel(panel)
			return
		}
		p.standby = panel
		p.mu.Unlock()
	})
}

func (p *directoryPicker) invalidateAndRewarm() {
	if p == nil {
		return
	}
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return
	}
	p.gen++
	stale := p.standby
	p.standby = 0
	p.scheduleWarmupLocked(themeRewarmDelay)
	p.mu.Unlock()

	if stale != 0 && p.dispatchAsync != nil && p.releasePanel != nil {
		p.dispatchAsync(func() {
			p.releasePanel(stale)
		})
	}
}

func (p *directoryPicker) popStandby() (objc.ID, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return 0, false
	}
	p.stopWarmTimerLocked()
	panel := p.standby
	p.standby = 0
	return panel, true
}

func (p *directoryPicker) isClosed() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.closed
}

func (p *directoryPicker) presentOpenPanel(panel objc.ID, message string, chooseFiles bool, onComplete func(chosen string)) {
	panel.Send(objcSel("setCanChooseFiles:"), chooseFiles)
	panel.Send(objcSel("setCanChooseDirectories:"), !chooseFiles)
	panel.Send(objcSel("setCanCreateDirectories:"), !chooseFiles)
	panel.Send(objcSel("setShowsHiddenFiles:"), false)
	panel.Send(objcSel("setAllowsMultipleSelection:"), false)
	panel.Send(objcSel("setResolvesAliases:"), false)
	if message != "" {
		panel.Send(objcSel("setMessage:"), nsString(message))
	}

	parent := p.parentNSWindow()
	block := objc.NewBlock(func(_ objc.Block, result int) {
		var chosen string
		if result == nsModalResponseOK {
			chosen = selectedPanelPath(panel)
		}
		// Balance our +1 retain inside the AppKit callback; never reuse a shown NSOpenPanel.
		panel.Send(objcSel("autorelease"))
		onComplete(chosen)
	})

	if parent != 0 {
		panel.Send(objcSel("beginSheetModalForWindow:completionHandler:"), parent, block)
	} else {
		panel.Send(objcSel("beginWithCompletionHandler:"), block)
	}
	block.Release()
}

func (p *directoryPicker) Pick(ctx context.Context, message string) (string, error) {
	return p.pickPath(ctx, message, false)
}

func (p *directoryPicker) PickFile(ctx context.Context, message string) (string, error) {
	return p.pickPath(ctx, message, true)
}

func (p *directoryPicker) pickPath(ctx context.Context, message string, chooseFiles bool) (string, error) {
	if p == nil || p.app == nil {
		return "", errors.New("application dialog unavailable")
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}

	panel, ok := p.popStandby()
	if !ok {
		return "", nil
	}

	presented := false
	var finished atomic.Bool
	done := make(chan string, 1)
	p.dispatchSync(func() {
		if p.isClosed() || ctx.Err() != nil {
			if panel != 0 && p.releasePanel != nil {
				p.releasePanel(panel)
			}
			return
		}
		if panel == 0 {
			panel = p.createPanel()
		}
		if panel == 0 {
			return
		}

		presented = true
		p.presentPanel(panel, message, chooseFiles, func(chosen string) {
			finished.Store(true)
			select {
			case done <- chosen:
			default:
			}
			p.scheduleWarmup(standbyReplenishDelay)
		})
	})

	if !presented {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		return "", nil
	}

	dismissActive := func() {
		if p.dispatchAsync != nil && p.cancelPanel != nil {
			p.dispatchAsync(func() {
				if !finished.Load() {
					p.cancelPanel(panel)
				}
			})
		}
	}

	select {
	case chosen := <-done:
		return chosen, nil
	case <-p.closedCh:
		dismissActive()
		return "", nil
	case <-ctx.Done():
		dismissActive()
		return "", ctx.Err()
	}
}

func (p *directoryPicker) parentNSWindow() objc.ID {
	if p.window != nil {
		if raw := p.window.NativeWindow(); raw != nil {
			// #nosec G103 -- Window.NativeWindow returns an NSWindow* pointer as unsafe.Pointer.
			return objc.ID(uintptr(raw))
		}
	}
	nsApp := objcClass("NSApplication").Send(objcSel("sharedApplication"))
	if win := nsApp.Send(objcSel("keyWindow")); win != 0 {
		return win
	}
	return nsApp.Send(objcSel("mainWindow"))
}

func selectedPanelPath(panel objc.ID) string {
	urls := panel.Send(objcSel("URLs"))
	if urls != 0 && objc.Send[int](urls, objcSel("count")) > 0 {
		url := urls.Send(objcSel("objectAtIndex:"), uint(0))
		if url != 0 {
			return nsStringToGo(url.Send(objcSel("path")))
		}
	}
	url := panel.Send(objcSel("URL"))
	if url != 0 {
		return nsStringToGo(url.Send(objcSel("path")))
	}
	return ""
}

func (p *directoryPicker) Close() {
	if p == nil {
		return
	}
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return
	}
	p.closed = true
	p.gen++
	close(p.closedCh)
	p.stopWarmTimerLocked()
	stale := p.standby
	p.standby = 0
	unsubs := p.unsubEvents
	p.unsubEvents = nil
	p.mu.Unlock()

	for _, unsub := range unsubs {
		if unsub != nil {
			unsub()
		}
	}
	if stale != 0 && p.dispatchSync != nil && p.releasePanel != nil {
		p.dispatchSync(func() {
			p.releasePanel(stale)
		})
	}
}
