//go:build darwin

package native

import (
	"runtime"
	"strings"
	"sync"
	"unsafe"

	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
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
			if _, err := purego.Dlopen(fw, purego.RTLD_NOW|purego.RTLD_GLOBAL); err != nil {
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
