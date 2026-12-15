//go:build darwin

package native

import (
	"sync/atomic"
	"testing"
	"time"

	"github.com/ebitengine/purego/objc"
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
