//go:build darwin

package native

import (
	"runtime"
	"strings"
	"sync"
	"unsafe"

	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
	"github.com/wailsapp/wails/v3/pkg/application"
)

const (
	frameworkFoundation = "/System/Library/Frameworks/Foundation.framework/Foundation"
	frameworkAppKit     = "/System/Library/Frameworks/AppKit.framework/AppKit"
)

var (
	cocoaFrameworksOnce sync.Once

	objcSelMu    sync.RWMutex
	objcSelCache = map[string]objc.SEL{}
)

func loadCocoaFrameworks() {
	cocoaFrameworksOnce.Do(func() {
		for _, fw := range []string{frameworkFoundation, frameworkAppKit} {
			if _, err := purego.Dlopen(fw, purego.RTLD_LAZY|purego.RTLD_GLOBAL); err != nil {
				panic("folio/native: failed to load " + fw + ": " + err.Error())
			}
		}
	})
}

func objcSel(name string) objc.SEL {
	objcSelMu.RLock()
	sel, ok := objcSelCache[name]
	objcSelMu.RUnlock()
	if ok {
		return sel
	}

	objcSelMu.Lock()
	defer objcSelMu.Unlock()
	if sel, ok = objcSelCache[name]; ok {
		return sel
	}
	sel = objc.RegisterName(name)
	objcSelCache[name] = sel
	return sel
}

func objcClass(name string) objc.ID {
	loadCocoaFrameworks()
	return objc.ID(objc.GetClass(name))
}

func nsString(s string) objc.ID {
	return objcClass("NSString").Send(objcSel("stringWithUTF8String:"), s)
}

func nsStringToGo(s objc.ID) string {
	if s == 0 {
		return ""
	}
	const nsUTF8StringEncoding uint = 4
	n := objc.Send[uint](s, objcSel("lengthOfBytesUsingEncoding:"), nsUTF8StringEncoding)
	if n == 0 {
		return ""
	}
	buf := make([]byte, n+1)
	// #nosec G103 -- purego FFI requires passing buffer pointer to -[NSString getCString:maxLength:encoding:].
	ok := objc.Send[bool](s, objcSel("getCString:maxLength:encoding:"), unsafe.Pointer(&buf[0]), n+1, nsUTF8StringEncoding)
	runtime.KeepAlive(buf)
	if !ok {
		return ""
	}
	return string(buf[:n])
}

// NSStringToGo converts an Objective-C NSString handle to a Go string.
func NSStringToGo(s objc.ID) string {
	return nsStringToGo(s)
}

// NSStringRoundTrip converts s to an Objective-C NSString and back inside an autorelease pool.
func NSStringRoundTrip(s string) string {
	var out string
	withAutoreleasePool(func() {
		out = nsStringToGo(nsString(s))
	})
	return out
}

// WithAutoreleasePool locks the current goroutine to its OS thread, drains an
// Objective-C NSAutoreleasePool around fn, and unlocks on return.
func WithAutoreleasePool(fn func()) {
	withAutoreleasePool(fn)
}

func withAutoreleasePool(fn func()) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	pool := objcClass("NSAutoreleasePool").Send(objcSel("alloc")).Send(objcSel("init"))
	defer pool.Send(objcSel("drain"))
	fn()
}

// InitStartupAppearanceAndLocale registers macOS default accent color and
// reads the OS dark mode and preferred language in a single autorelease pool.
func InitStartupAppearanceAndLocale() (isDark bool, preferredLang string) {
	withAutoreleasePool(func() {
		defaults := objcClass("NSUserDefaults").Send(objcSel("standardUserDefaults"))

		key := nsString("AppleAccentColor")
		val := objcClass("NSNumber").Send(objcSel("numberWithInteger:"), 0)
		dict := objcClass("NSDictionary").Send(objcSel("dictionaryWithObject:forKey:"), val, key)
		defaults.Send(objcSel("registerDefaults:"), dict)

		style := defaults.Send(objcSel("stringForKey:"), nsString("AppleInterfaceStyle"))
		isDark = strings.EqualFold(strings.TrimSpace(nsStringToGo(style)), "dark")

		langs := objcClass("NSLocale").Send(objcSel("preferredLanguages"))
		if langs != 0 && objc.Send[uint](langs, objcSel("count")) > 0 {
			first := langs.Send(objcSel("objectAtIndex:"), uint(0))
			preferredLang = strings.TrimSpace(nsStringToGo(first))
		}
	})
	return isDark, preferredLang
}

// SetWindowAppearance updates the macOS NSWindow appearance so native titlebars,
// context menus, and attached sheets match Folio's active theme.
func SetWindowAppearance(win application.Window, appearance string) {
	if win == nil {
		return
	}
	application.InvokeSync(func() {
		raw := win.NativeWindow()
		if raw == nil {
			return
		}
		// #nosec G103 -- Window.NativeWindow returns an NSWindow* pointer as unsafe.Pointer.
		nsWin := objc.ID(uintptr(raw))
		switch appearance {
		case "light", "dark":
			name := "NSAppearanceNameAqua"
			if appearance == "dark" {
				name = "NSAppearanceNameDarkAqua"
			}
			ap := objcClass("NSAppearance").Send(objcSel("appearanceNamed:"), nsString(name))
			if ap != 0 {
				nsWin.Send(objcSel("setAppearance:"), ap)
			}
		default:
			nsWin.Send(objcSel("setAppearance:"), objc.ID(0))
		}
	})
}

// RegisterAccentColorDefault aligns macOS AppKit controls with Folio's Darkroom Vermilion.
// It registers AppleAccentColor=0 (macOS System Red) in NSRegistrationDomain so
// Multicolor systems adopt red without overriding explicit user system accent choices.
func RegisterAccentColorDefault() {
	withAutoreleasePool(func() {
		key := nsString("AppleAccentColor")
		val := objcClass("NSNumber").Send(objcSel("numberWithInteger:"), 0)
		dict := objcClass("NSDictionary").Send(objcSel("dictionaryWithObject:forKey:"), val, key)
		objcClass("NSUserDefaults").Send(objcSel("standardUserDefaults")).Send(objcSel("registerDefaults:"), dict)
	})
}

// IsSystemDarkMode reports whether macOS currently uses Dark Appearance.
func IsSystemDarkMode() bool {
	dark := false
	withAutoreleasePool(func() {
		defaults := objcClass("NSUserDefaults").Send(objcSel("standardUserDefaults"))
		style := defaults.Send(objcSel("stringForKey:"), nsString("AppleInterfaceStyle"))
		dark = strings.EqualFold(strings.TrimSpace(nsStringToGo(style)), "dark")
	})
	return dark
}

// SystemPreferredLanguage returns the first preferred language tag configured in macOS.
func SystemPreferredLanguage() string {
	preferred := ""
	withAutoreleasePool(func() {
		langs := objcClass("NSLocale").Send(objcSel("preferredLanguages"))
		if langs == 0 {
			return
		}
		if objc.Send[uint](langs, objcSel("count")) == 0 {
			return
		}
		first := langs.Send(objcSel("objectAtIndex:"), uint(0))
		preferred = strings.TrimSpace(nsStringToGo(first))
	})
	return preferred
}

// PerformHapticFeedback triggers a macOS NSHapticFeedbackManager detent on the
// Force Touch trackpad when supported by hardware and allowed by the system.
func PerformHapticFeedback(pattern string) {
	var patternCode int
	switch pattern {
	case "alignment":
		patternCode = 1 // NSHapticFeedbackPatternAlignment
	case "level":
		patternCode = 2 // NSHapticFeedbackPatternLevelChange
	case "generic":
		patternCode = 0 // NSHapticFeedbackPatternGeneric
	default:
		return
	}

	const performanceTimeNow uint = 1 // NSHapticFeedbackPerformanceTimeNow
	trigger := func() {
		withAutoreleasePool(func() {
			cls := objcClass("NSHapticFeedbackManager")
			if cls == 0 {
				return
			}
			performer := cls.Send(objcSel("defaultPerformer"))
			if performer == 0 {
				return
			}
			performer.Send(objcSel("performFeedbackPattern:performanceTime:"), patternCode, performanceTimeNow)
		})
	}

	if application.Get() != nil {
		application.InvokeAsync(trigger)
		return
	}
	trigger()
}
