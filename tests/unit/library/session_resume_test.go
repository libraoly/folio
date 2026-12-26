package library_test

import (
	"context"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"testing"
	"time"

	"folio/internal/library"
)

func TestSessionConcurrentResumeBackgroundWork(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	mgr, err := library.NewManager(ctx, filepath.Join(t.TempDir(), "app"), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "ResumeRoot")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	for i := range 2 {
		p := filepath.Join(rootDir, "img_"+strconv.Itoa(i)+".jpg")
		if err := os.WriteFile(p, []byte("dummy-"+strconv.Itoa(i)), 0o600); err != nil {
			t.Fatalf("WriteFile: %v", err)
		}
	}
	if _, err := sess.AddRoot(ctx, rootDir, "ResumeRoot"); err != nil {
		t.Fatalf("AddRoot: %v", err)
	}

	const calls = 8
	gate := make(chan struct{})
	var wg sync.WaitGroup
	for range calls {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-gate
			sess.StartResumeBackgroundWork()
		}()
	}
	close(gate)
	wg.Wait()

	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}
}
