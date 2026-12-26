package desktop_test

import (
	"context"
	"testing"
	"time"

	"folio/internal/desktop"
	"folio/internal/library"
	"folio/internal/media"
)

func TestResolveLocale(t *testing.T) {
	cases := []struct {
		name      string
		pref      library.LanguagePreference
		systemTag string
		want      desktop.Locale
	}{
		{name: "explicit en overrides zh os", pref: library.LanguageEN, systemTag: "zh-Hans-CN", want: desktop.LocaleEN},
		{name: "explicit zh-CN overrides en os", pref: library.LanguageZhCN, systemTag: "en-US", want: desktop.LocaleZhCN},
		{name: "system zh-Hans-CN", pref: library.LanguageSystem, systemTag: "zh-Hans-CN", want: desktop.LocaleZhCN},
		{name: "system zh-CN", pref: library.LanguageSystem, systemTag: "zh-CN", want: desktop.LocaleZhCN},
		{name: "system en-US", pref: library.LanguageSystem, systemTag: "en-US", want: desktop.LocaleEN},
		{name: "system empty defaults to en", pref: library.LanguageSystem, systemTag: "", want: desktop.LocaleEN},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := desktop.ResolveLocale(tc.pref, tc.systemTag); got != tc.want {
				t.Fatalf("ResolveLocale(%q, %q) = %q, want %q", tc.pref, tc.systemTag, got, tc.want)
			}
		})
	}
}

func TestRuntimeLocaleSwitching(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	mgr, err := library.NewManager(ctx, t.TempDir(), library.WithMediaBackend(media.NewBackend()), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	rt := desktop.NewRuntime(mgr, nil)
	if got := rt.Locale(); got != desktop.LocaleEN {
		t.Fatalf("default Runtime.Locale() = %q, want %q", got, desktop.LocaleEN)
	}

	rt.SetSystemLocale("zh-Hans-CN")
	if got := rt.Locale(); got != desktop.LocaleZhCN {
		t.Fatalf("after SetSystemLocale(zh-Hans-CN) Locale() = %q, want %q", got, desktop.LocaleZhCN)
	}

	if _, err := mgr.UpdateLanguage("en"); err != nil {
		t.Fatalf("UpdateLanguage(en): %v", err)
	}
	if got := rt.Locale(); got != desktop.LocaleEN {
		t.Fatalf("after UpdateLanguage(en) Locale() = %q, want %q", got, desktop.LocaleEN)
	}

	if _, err := mgr.UpdateLanguage("zh-CN"); err != nil {
		t.Fatalf("UpdateLanguage(zh-CN): %v", err)
	}
	if got := rt.Locale(); got != desktop.LocaleZhCN {
		t.Fatalf("after UpdateLanguage(zh-CN) Locale() = %q, want %q", got, desktop.LocaleZhCN)
	}
}

func TestBuildApplicationMenuLocalization(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	mgr, err := library.NewManager(ctx, t.TempDir(), library.WithMediaBackend(media.NewBackend()), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	rt := desktop.NewRuntime(mgr, nil)
	if _, err := mgr.UpdateLanguage("en"); err != nil {
		t.Fatalf("UpdateLanguage(en): %v", err)
	}
	enMenu := desktop.BuildApplicationMenu(rt)
	for _, want := range []string{"File", "View", "Help", "Export…", "Open Logs Folder"} {
		if enMenu.FindByLabel(want) == nil {
			t.Fatalf("EN menu missing item %q", want)
		}
	}

	if _, err := mgr.UpdateLanguage("zh-CN"); err != nil {
		t.Fatalf("UpdateLanguage(zh-CN): %v", err)
	}
	zhMenu := desktop.BuildApplicationMenu(rt)
	for _, want := range []string{"文件", "显示", "帮助", "导出…", "打开日志文件夹"} {
		if zhMenu.FindByLabel(want) == nil {
			t.Fatalf("zh-CN menu missing item %q", want)
		}
	}
}
