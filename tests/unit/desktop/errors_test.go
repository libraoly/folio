package desktop_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strings"
	"testing"

	"folio/internal/desktop"
	"folio/internal/library"
)

func TestUserErrorMappingAndSanitization(t *testing.T) {
	var logBuf bytes.Buffer
	rt := desktop.NewRuntime(nil, slog.New(slog.NewTextHandler(&logBuf, &slog.HandlerOptions{Level: slog.LevelDebug})))

	if got := rt.UserError("add folder", nil); got != nil {
		t.Fatalf("expected nil, got %v", got)
	}
	if got := rt.UserError("add folder", context.Canceled); !errors.Is(got, context.Canceled) {
		t.Fatalf("expected context.Canceled passthrough, got %v", got)
	}

	cases := []struct {
		name    string
		op      string
		err     error
		wantSub []string
		forbid  []string
		wantLog string
	}{
		{
			name: "overlap same",
			op:   "add folder",
			err: &library.OverlappingRootError{
				Kind:          library.OverlapSame,
				CandidatePath: "/Users/liaoyu/Pictures/folio-samples/01-lr-ps-png",
				ExistingPath:  "/Users/liaoyu/Pictures/folio-samples/01-lr-ps-png",
				ExistingLabel: "01-lr-ps-png",
			},
			wantSub: []string{"Folder already linked", "“01-lr-ps-png” is already in this library."},
			forbid:  []string{"/Users/liaoyu"},
		},
		{
			name: "overlap contains existing",
			op:   "add folder",
			err: &library.OverlappingRootError{
				Kind:          library.OverlapContainsExisting,
				CandidatePath: "/Users/liaoyu/Pictures/folio-samples",
				ExistingPath:  "/Users/liaoyu/Pictures/folio-samples/01-lr-ps-png",
				ExistingLabel: "01-lr-ps-png",
			},
			wantSub: []string{"Cannot add parent folder", "“folio-samples” already includes linked folder “01-lr-ps-png”."},
			forbid:  []string{"/Users/liaoyu"},
		},
		{
			name: "overlap inside existing",
			op:   "add folder",
			err: &library.OverlappingRootError{
				Kind:          library.OverlapInsideExisting,
				CandidatePath: "/Users/liaoyu/Pictures/folio-samples/01-lr-ps-png",
				ExistingPath:  "/Users/liaoyu/Pictures/folio-samples",
				ExistingLabel: "",
			},
			wantSub: []string{"Folder already covered", "“01-lr-ps-png” is inside linked folder “folio-samples”."},
			forbid:  []string{"/Users/liaoyu"},
		},
		{
			name:    "outside roots single",
			op:      "relocate missing",
			err:     fmt.Errorf("%w: /Users/liaoyu/Desktop/stray.jpg", library.ErrOutsideIndexedRoots),
			wantSub: []string{"File outside linked folders", "Choose a file inside one of this library’s linked folders."},
			forbid:  []string{"/Users/liaoyu"},
		},
		{
			name:    "outside roots batch",
			op:      "batch relocate missing assets",
			err:     fmt.Errorf("%w: /Users/liaoyu/Desktop", library.ErrOutsideIndexedRoots),
			wantSub: []string{"Folder outside linked folders", "Choose a folder inside one of this library’s linked folders."},
			forbid:  []string{"/Users/liaoyu"},
		},
		{
			name:    "asset path conflict",
			op:      "relocate missing",
			err:     fmt.Errorf("%w: sub/photo.jpg", library.ErrAssetPathConflict),
			wantSub: []string{"Photo already indexed"},
		},
		{
			name:    "not directory",
			op:      "add folder",
			err:     fmt.Errorf("%w: /Users/liaoyu/Pictures/photo.jpg", library.ErrNotDirectory),
			wantSub: []string{"Selected path is not a folder"},
			forbid:  []string{"/Users/liaoyu"},
		},
		{
			name:    "not file",
			op:      "relocate missing",
			err:     fmt.Errorf("%w: /Users/liaoyu/Pictures", library.ErrNotFile),
			wantSub: []string{"Selected path is not a valid photo"},
			forbid:  []string{"/Users/liaoyu"},
		},
		{
			name:    "unsupported format",
			op:      "relocate missing",
			err:     fmt.Errorf("%w: notes.txt", library.ErrUnsupportedFormat),
			wantSub: []string{"Unsupported image format"},
		},
		{
			name:    "tag exists",
			op:      "create tag",
			err:     library.ErrTagExists,
			wantSub: []string{"Tag already exists"},
		},
		{
			name:    "invalid tag name",
			op:      "create tag",
			err:     library.ErrInvalidTagName,
			wantSub: []string{"Invalid tag name", "1 and 64 characters"},
		},
		{
			name:    "invalid exif value",
			op:      "update EXIF",
			err:     fmt.Errorf("%w: aperture must be between 0 and 256", library.ErrInvalidExifValue),
			wantSub: []string{"Invalid EXIF value", "Aperture must be between 0 and 256."},
		},
		{
			name:    "permission denied",
			op:      "add folder",
			err:     fmt.Errorf("stat root dir: %w", os.ErrPermission),
			wantSub: []string{"Permission denied", "System Settings"},
		},
		{
			name:    "not exist",
			op:      "relocate folder",
			err:     fmt.Errorf("stat root dir: %w", os.ErrNotExist),
			wantSub: []string{"Folder or file not found"},
		},
		{
			name:    "sqlite busy",
			op:      "update metadata",
			err:     errors.New("SQLITE_BUSY: database is locked"),
			wantSub: []string{"Could not save photo metadata", "library database is busy"},
			forbid:  []string{"SQLITE_BUSY"},
		},
		{
			name:    "unexpected error logs full details",
			op:      "purge cache",
			err:     errors.New("remove /Users/liaoyu/.folio/thumbs/01: i/o error"),
			wantSub: []string{"Could not clear thumbnail cache", "Check folder permissions"},
			forbid:  []string{"/Users/liaoyu", "i/o error"},
			wantLog: "remove /Users/liaoyu/.folio/thumbs/01: i/o error",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			logBuf.Reset()
			out := rt.UserError(tc.op, tc.err)
			if out == nil {
				t.Fatal("expected non-nil error")
			}
			msg := out.Error()
			for _, sub := range tc.wantSub {
				if !strings.Contains(msg, sub) {
					t.Errorf("message %q missing %q", msg, sub)
				}
			}
			for _, bad := range tc.forbid {
				if strings.Contains(msg, bad) {
					t.Errorf("message %q unexpectedly leaked %q", msg, bad)
				}
			}
			if tc.wantLog != "" && !strings.Contains(logBuf.String(), tc.wantLog) {
				t.Errorf("expected log to contain %q, got %q", tc.wantLog, logBuf.String())
			}
		})
	}
}

func TestFormatScanSummaryErrors(t *testing.T) {
	in := []string{
		"hash /Users/liaoyu/Pictures/locked.jpg: open /Users/liaoyu/Pictures/locked.jpg: permission denied",
		"walk /Users/liaoyu/Pictures/missing_dir: lstat /Users/liaoyu/Pictures/missing_dir: no such file or directory",
		"invalidate thumbs: remove stale thumb",
		"stat: open /Users/liaoyu/Pictures/weird.jpg: input/output error",
	}
	got := desktop.FormatScanSummaryErrors(in)
	if len(got) != len(in) {
		t.Fatalf("len = %d, want %d", len(got), len(in))
	}
	want := []string{
		"Permission denied reading “locked.jpg”.",
		"File disappeared during scan (“missing_dir”).",
		"Could not clear outdated thumbnails.",
		"Could not read “weird.jpg”.",
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("got[%d] = %q, want %q", i, got[i], want[i])
		}
		if strings.Contains(got[i], "/Users/liaoyu") {
			t.Errorf("got[%d] leaked full path: %q", i, got[i])
		}
	}
}

func TestUserErrorAndScanSummaryZhCN(t *testing.T) {
	var logBuf bytes.Buffer
	rt := desktop.NewRuntime(nil, slog.New(slog.NewTextHandler(&logBuf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	rt.SetSystemLocale("zh-Hans-CN")

	cases := []struct {
		name    string
		op      string
		err     error
		wantSub []string
	}{
		{
			name:    "invalid language",
			op:      "update language",
			err:     library.ErrInvalidLanguage,
			wantSub: []string{"界面语言无效", "简体中文"},
		},
		{
			name:    "tag exists",
			op:      "create tag",
			err:     library.ErrTagExists,
			wantSub: []string{"标签已存在"},
		},
		{
			name:    "permission error",
			op:      "add folder",
			err:     os.ErrPermission,
			wantSub: []string{"没有访问权限", "系统设置"},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			out := rt.UserError(tc.op, tc.err)
			if out == nil {
				t.Fatal("expected non-nil error")
			}
			msg := out.Error()
			for _, sub := range tc.wantSub {
				if !strings.Contains(msg, sub) {
					t.Errorf("message %q missing %q", msg, sub)
				}
			}
		})
	}

	scanGot := desktop.FormatScanSummaryErrorsForLocale(desktop.LocaleZhCN, []string{
		"hash /Users/liaoyu/Pictures/locked.jpg: open /Users/liaoyu/Pictures/locked.jpg: permission denied",
		"invalidate thumbs: remove stale thumb",
	})
	if len(scanGot) != 2 || !strings.Contains(scanGot[0], "locked.jpg") || scanGot[1] != "无法清理过期缩略图。" {
		t.Fatalf("FormatScanSummaryErrorsForLocale(zh-CN) = %+v", scanGot)
	}
}
