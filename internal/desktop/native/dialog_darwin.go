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

// DirectoryPickerHooks overrides AppKit and Wails dispatch primitives for deterministic tests.
type DirectoryPickerHooks struct {
	CreatePanel   func() objc.ID
	ReleasePanel  func(objc.ID)
	PresentPanel  func(panel objc.ID, message string, chooseFiles bool, onComplete func(chosen string))
	CancelPanel   func(objc.ID)
	DispatchAsync func(func())
	DispatchSync  func(func())
}

// DarwinDirectoryPicker manages a macOS NSOpenPanel directory picker backed by a pre-warmed standby panel.
type DarwinDirectoryPicker struct {
	app    *application.App
	window application.Window

	pickMu       sync.Mutex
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
	return NewDirectoryPickerWithHooks(app, win, DirectoryPickerHooks{})
}

// NewDirectoryPickerWithHooks creates a DarwinDirectoryPicker with optional hook overrides.
func NewDirectoryPickerWithHooks(app *application.App, win application.Window, hooks DirectoryPickerHooks) *DarwinDirectoryPicker {
	p := &DarwinDirectoryPicker{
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
	if hooks.CreatePanel != nil {
		p.createPanel = hooks.CreatePanel
	}
	if hooks.ReleasePanel != nil {
		p.releasePanel = hooks.ReleasePanel
	}
	if hooks.PresentPanel != nil {
		p.presentPanel = hooks.PresentPanel
	}
	if hooks.CancelPanel != nil {
		p.cancelPanel = hooks.CancelPanel
	}
	if hooks.DispatchAsync != nil {
		p.dispatchAsync = hooks.DispatchAsync
	}
	if hooks.DispatchSync != nil {
		p.dispatchSync = hooks.DispatchSync
	}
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

// AttachLifecycle subscribes to window navigation and theme change events for panel pre-warming.
func (p *DarwinDirectoryPicker) AttachLifecycle() {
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

// ScheduleWarmup schedules creation of a standby NSOpenPanel after delay.
func (p *DarwinDirectoryPicker) ScheduleWarmup(delay time.Duration) {
	p.scheduleWarmup(delay)
}

// Standby returns the current cached standby panel handle without consuming it.
func (p *DarwinDirectoryPicker) Standby() objc.ID {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.standby
}

// SetStandby stores id as the standby panel handle (intended for tests).
func (p *DarwinDirectoryPicker) SetStandby(id objc.ID) {
	p.mu.Lock()
	p.standby = id
	p.mu.Unlock()
}

// AddEventUnsub registers an event unsubscriber callback (intended for tests).
func (p *DarwinDirectoryPicker) AddEventUnsub(fn func()) {
	p.mu.Lock()
	p.unsubEvents = append(p.unsubEvents, fn)
	p.mu.Unlock()
}

// PopStandby removes and returns the cached standby panel handle if open.
func (p *DarwinDirectoryPicker) PopStandby() (objc.ID, bool) {
	return p.popStandby()
}

// InvalidateAndRewarm releases any cached standby panel and schedules a fresh warmup.
func (p *DarwinDirectoryPicker) InvalidateAndRewarm() {
	p.invalidateAndRewarm()
}

// Invalidate releases any cached standby panel and schedules a fresh warmup.
func (p *DarwinDirectoryPicker) Invalidate() {
	p.invalidateAndRewarm()
}

func (p *DarwinDirectoryPicker) scheduleWarmup(delay time.Duration) {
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

func (p *DarwinDirectoryPicker) stopWarmTimerLocked() {
	if p.warmTimer != nil {
		p.warmTimer.Stop()
		p.warmTimer = nil
	}
	p.warmTimerSeq++
}

func (p *DarwinDirectoryPicker) scheduleWarmupLocked(delay time.Duration) {
	p.stopWarmTimerLocked()
	timerSeq := p.warmTimerSeq
	gen := p.gen
	p.warmTimer = time.AfterFunc(delay, func() {
		p.warmStandby(timerSeq, gen)
	})
}

func (p *DarwinDirectoryPicker) warmStandby(expectedTimerSeq uint64, expectedGen uint64) {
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

func (p *DarwinDirectoryPicker) invalidateAndRewarm() {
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

func (p *DarwinDirectoryPicker) popStandby() (objc.ID, bool) {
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

func (p *DarwinDirectoryPicker) isClosed() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.closed
}

func (p *DarwinDirectoryPicker) presentOpenPanel(panel objc.ID, message string, chooseFiles bool, onComplete func(chosen string)) {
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

// Pick prompts the user to select a directory.
func (p *DarwinDirectoryPicker) Pick(ctx context.Context, message string) (string, error) {
	return p.pickPath(ctx, message, false)
}

// PickFile prompts the user to select a file.
func (p *DarwinDirectoryPicker) PickFile(ctx context.Context, message string) (string, error) {
	return p.pickPath(ctx, message, true)
}

func (p *DarwinDirectoryPicker) pickPath(ctx context.Context, message string, chooseFiles bool) (string, error) {
	if p == nil || p.app == nil {
		return "", errors.New("application dialog unavailable")
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}

	p.pickMu.Lock()
	defer p.pickMu.Unlock()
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

func (p *DarwinDirectoryPicker) parentNSWindow() objc.ID {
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

// Close tears down timers, event subscriptions, and any cached standby panel.
func (p *DarwinDirectoryPicker) Close() {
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
