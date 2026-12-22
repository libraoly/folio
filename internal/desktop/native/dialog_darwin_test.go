//go:build darwin

package native

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"github.com/ebitengine/purego/objc"
	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestDirectoryPickerStandbyLifecycle(t *testing.T) {
	var nextID atomic.Uintptr
	var created atomic.Int32
	var released atomic.Int32
	releasedIDs := make(chan objc.ID, 8)

	picker := newDirectoryPicker(nil, nil)
	picker.createPanel = func() objc.ID {
		created.Add(1)
		return objc.ID(nextID.Add(1))
	}
	picker.releasePanel = func(id objc.ID) {
		released.Add(1)
		releasedIDs <- id
	}
	picker.dispatchAsync = func(fn func()) {
		fn()
	}
	picker.dispatchSync = func(fn func()) {
		fn()
	}

	// Warmup creates a single standby panel; popStandby consumes it once without reuse.
	picker.scheduleWarmup(5 * time.Millisecond)
	deadline := time.Now().Add(time.Second)
	for {
		picker.mu.Lock()
		ready := picker.standby
		picker.mu.Unlock()
		if ready != 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("timed out waiting for standby panel warmup")
		}
		time.Sleep(5 * time.Millisecond)
	}

	first, ok := picker.popStandby()
	if !ok || first == 0 {
		t.Fatalf("expected warmed standby panel, got id=%v ok=%v", first, ok)
	}
	second, ok := picker.popStandby()
	if !ok || second != 0 {
		t.Fatalf("expected empty slot after single consumption, got id=%v ok=%v", second, ok)
	}
	if got := created.Load(); got != 1 {
		t.Fatalf("created count = %d, want 1", got)
	}

	// invalidateAndRewarm discards unused standby and creates a fresh replacement.
	picker.mu.Lock()
	picker.standby = objc.ID(99)
	picker.mu.Unlock()

	unsubCalled := false
	picker.mu.Lock()
	picker.unsubEvents = append(picker.unsubEvents, func() { unsubCalled = true })
	picker.mu.Unlock()

	picker.invalidateAndRewarm()
	select {
	case got := <-releasedIDs:
		if got != objc.ID(99) {
			t.Fatalf("released id = %v, want 99", got)
		}
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for stale standby release")
	}

	// Close stops timers, unsubscribes listeners, and releases any remaining standby once.
	picker.mu.Lock()
	picker.standby = objc.ID(123)
	picker.mu.Unlock()

	picker.Close()
	picker.Close() // idempotent

	if !unsubCalled {
		t.Fatal("expected event unsubscriber to be invoked on Close")
	}
	select {
	case got := <-releasedIDs:
		if got != objc.ID(123) {
			t.Fatalf("closed release id = %v, want 123", got)
		}
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for standby release on Close")
	}

	if _, ok := picker.popStandby(); ok {
		t.Fatal("expected popStandby to return ok=false after Close")
	}

	// Late in-flight warmup after Close must never cache a panel.
	entered := make(chan struct{})
	gate := make(chan struct{})
	finished := make(chan struct{})

	picker2 := newDirectoryPicker(nil, nil)
	picker2.createPanel = func() objc.ID {
		return objc.ID(nextID.Add(1))
	}
	picker2.releasePanel = func(id objc.ID) {
		released.Add(1)
		releasedIDs <- id
	}
	picker2.dispatchAsync = func(fn func()) {
		close(entered)
		<-gate
		fn()
		close(finished)
	}
	picker2.dispatchSync = func(fn func()) {
		fn()
	}

	picker2.scheduleWarmup(5 * time.Millisecond)
	select {
	case <-entered:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for warmup dispatch")
	}
	picker2.Close()
	close(gate)
	select {
	case <-finished:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for late warmup completion")
	}

	picker2.mu.Lock()
	leaked := picker2.standby
	picker2.mu.Unlock()
	if leaked != 0 {
		t.Fatalf("expected no cached standby after Close, got %v", leaked)
	}
}

func TestDirectoryPickerContextCancellation(t *testing.T) {
	t.Run("pre-canceled context preserves standby panel", func(t *testing.T) {
		picker := newDirectoryPicker(new(application.App), nil)
		picker.mu.Lock()
		picker.standby = objc.ID(42)
		picker.mu.Unlock()

		ctx, cancel := context.WithCancel(context.Background())
		cancel()

		chosen, err := picker.Pick(ctx, "Pick")
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("err = %v, want context.Canceled", err)
		}
		if chosen != "" {
			t.Fatalf("chosen = %q, want empty", chosen)
		}

		picker.mu.Lock()
		preserved := picker.standby
		picker.mu.Unlock()
		if preserved != objc.ID(42) {
			t.Fatalf("standby = %v, want 42 preserved", preserved)
		}
	})

	t.Run("canceled before dispatchSync releases popped panel and skips present", func(t *testing.T) {
		picker := newDirectoryPicker(new(application.App), nil)
		picker.mu.Lock()
		picker.standby = objc.ID(55)
		picker.mu.Unlock()

		var released atomic.Uintptr
		var presented atomic.Bool
		ctx, cancel := context.WithCancel(context.Background())

		picker.releasePanel = func(id objc.ID) {
			released.Store(uintptr(id))
		}
		picker.presentPanel = func(_ objc.ID, _ string, _ bool, _ func(string)) {
			presented.Store(true)
		}
		picker.dispatchSync = func(fn func()) {
			cancel()
			fn()
		}

		_, err := picker.Pick(ctx, "Pick")
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("err = %v, want context.Canceled", err)
		}
		if presented.Load() {
			t.Fatal("presentPanel should not run after cancellation")
		}
		if got := objc.ID(released.Load()); got != objc.ID(55) {
			t.Fatalf("released = %v, want 55", got)
		}
	})

	t.Run("canceled while sheet open dispatches cancelPanel", func(t *testing.T) {
		picker := newDirectoryPicker(new(application.App), nil)
		picker.mu.Lock()
		picker.standby = objc.ID(77)
		picker.mu.Unlock()

		canceledPanel := make(chan objc.ID, 1)
		picker.dispatchSync = func(fn func()) { fn() }
		picker.dispatchAsync = func(fn func()) { go fn() }
		picker.presentPanel = func(_ objc.ID, _ string, _ bool, _ func(string)) {}
		picker.cancelPanel = func(id objc.ID) {
			canceledPanel <- id
		}

		ctx, cancel := context.WithCancel(context.Background())
		go func() {
			time.Sleep(10 * time.Millisecond)
			cancel()
		}()

		_, err := picker.Pick(ctx, "Pick")
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("err = %v, want context.Canceled", err)
		}
		select {
		case got := <-canceledPanel:
			if got != objc.ID(77) {
				t.Fatalf("canceled panel = %v, want 77", got)
			}
		case <-time.After(time.Second):
			t.Fatal("timed out waiting for cancelPanel")
		}
	})

	t.Run("completion running before async cancel skips cancelPanel", func(t *testing.T) {
		picker := newDirectoryPicker(new(application.App), nil)
		defer picker.Close()
		picker.mu.Lock()
		picker.standby = objc.ID(88)
		picker.mu.Unlock()

		var cancelCalled atomic.Bool
		var completeFn func(string)
		picker.dispatchSync = func(fn func()) { fn() }
		picker.dispatchAsync = func(fn func()) {
			// Run completion first on the simulated main thread, then the cancel task.
			completeFn("/tmp/chosen")
			fn()
		}
		picker.presentPanel = func(_ objc.ID, _ string, _ bool, onComplete func(string)) {
			completeFn = onComplete
		}
		picker.cancelPanel = func(_ objc.ID) {
			cancelCalled.Store(true)
		}

		ctx, cancel := context.WithCancel(context.Background())
		go func() {
			time.Sleep(10 * time.Millisecond)
			cancel()
		}()

		// Force the select to wake on ctx.Done before reading done by closing ctx while completeFn is deferred.
		chosen, err := picker.Pick(ctx, "Pick")
		// Wait briefly for any dispatched async goroutine (dispatchAsync runs inline here).
		if !errors.Is(err, context.Canceled) && chosen != "/tmp/chosen" {
			t.Fatalf("unexpected Pick result chosen=%q err=%v", chosen, err)
		}
		if cancelCalled.Load() {
			t.Fatal("cancelPanel must not run after completion already finished")
		}
	})

	t.Run("complete races concurrently with context cancel", func(t *testing.T) {
		picker := newDirectoryPicker(new(application.App), nil)
		defer picker.Close()
		picker.mu.Lock()
		picker.standby = objc.ID(99)
		picker.mu.Unlock()

		presentedCh := make(chan func(string), 1)
		picker.dispatchSync = func(fn func()) { fn() }
		picker.dispatchAsync = func(fn func()) { go fn() }
		var gotChooseFiles atomic.Bool
		picker.presentPanel = func(_ objc.ID, _ string, chooseFiles bool, onComplete func(string)) {
			gotChooseFiles.Store(chooseFiles)
			presentedCh <- onComplete
		}
		picker.cancelPanel = func(_ objc.ID) {}

		ctx, cancel := context.WithCancel(context.Background())
		doneCh := make(chan error, 1)
		go func() {
			_, err := picker.PickFile(ctx, "Pick File")
			doneCh <- err
		}()

		onComplete := <-presentedCh
		if !gotChooseFiles.Load() {
			t.Fatal("expected PickFile to pass chooseFiles=true")
		}
		gate := make(chan struct{})
		go func() {
			<-gate
			onComplete("/tmp/chosen")
		}()
		go func() {
			<-gate
			cancel()
		}()
		close(gate)

		select {
		case err := <-doneCh:
			if err != nil && !errors.Is(err, context.Canceled) {
				t.Fatalf("unexpected Pick err: %v", err)
			}
		case <-time.After(3 * time.Second):
			t.Fatal("timed out waiting for Pick")
		}
	})
}
