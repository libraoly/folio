//go:build darwin

package native_test

import (
	"os/exec"
	"strings"
	"testing"

	"folio/internal/desktop/native"

	"github.com/ebitengine/purego/objc"
)

func TestRegisterAccentColorDefault(t *testing.T) {
	native.RegisterAccentColorDefault()

	var isRed bool
	var aquaName, darkName string
	var aquaR, aquaG, aquaB float64
	var darkR, darkG, darkB float64

	// Check whether the host user explicitly pinned a non-Multicolor global AppleAccentColor.
	out, err := exec.Command("defaults", "read", "-g", "AppleAccentColor").Output()
	globalOverridden := err == nil && strings.TrimSpace(string(out)) != "" && strings.TrimSpace(string(out)) != "0"

	native.WithAutoreleasePool(func() {
		srgb := objc.ID(objc.GetClass("NSColorSpace")).Send(objc.RegisterName("sRGBColorSpace"))

		readAccentForAppearance := func(name string) (float64, float64, float64) {
			nsName := objc.ID(objc.GetClass("NSString")).Send(objc.RegisterName("stringWithUTF8String:"), name)
			app := objc.ID(objc.GetClass("NSAppearance")).Send(objc.RegisterName("appearanceNamed:"), nsName)
			if app == 0 {
				t.Fatalf("appearanceNamed %q returned nil", name)
			}
			var r, g, b float64
			block := objc.NewBlock(func(_ objc.Block) {
				accent := objc.ID(objc.GetClass("NSColor")).Send(objc.RegisterName("controlAccentColor")).Send(objc.RegisterName("colorUsingColorSpace:"), srgb)
				if accent == 0 {
					return
				}
				r = objc.Send[float64](accent, objc.RegisterName("redComponent"))
				g = objc.Send[float64](accent, objc.RegisterName("greenComponent"))
				b = objc.Send[float64](accent, objc.RegisterName("blueComponent"))
			})
			defer block.Release()
			app.Send(objc.RegisterName("performAsCurrentDrawingAppearance:"), block)
			return r, g, b
		}

		aquaName = "NSAppearanceNameAqua"
		aquaR, aquaG, aquaB = readAccentForAppearance(aquaName)

		darkName = "NSAppearanceNameDarkAqua"
		darkR, darkG, darkB = readAccentForAppearance(darkName)

		isRed = aquaR > aquaG && aquaR > aquaB && darkR > darkG && darkR > darkB
	})

	if !globalOverridden && !isRed {
		t.Fatalf(
			"expected red accent in Aqua and DarkAqua after RegisterAccentColorDefault, got %s=(%.2f,%.2f,%.2f) %s=(%.2f,%.2f,%.2f)",
			aquaName, aquaR, aquaG, aquaB,
			darkName, darkR, darkG, darkB,
		)
	}
}

func TestNSStringRoundTrip(t *testing.T) {
	if got := native.NSStringToGo(0); got != "" {
		t.Fatalf("NSStringToGo(0) = %q, want empty", got)
	}
	for _, want := range []string{"", "Add Photo Folder", "/Users/测试/Desktop/照片 📷"} {
		got := native.NSStringRoundTrip(want)
		if got != want {
			t.Fatalf("round-trip %q -> %q", want, got)
		}
	}
}

func TestPerformHapticFeedback(t *testing.T) {
	for _, pattern := range []string{"alignment", "level", "generic", "", "unknown"} {
		native.PerformHapticFeedback(pattern)
	}
}
