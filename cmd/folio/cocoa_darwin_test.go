//go:build darwin

package main

import (
	"os/exec"
	"strings"
	"testing"

	"github.com/ebitengine/purego/objc"
)

func TestRegisterMacAccentColorDefault(t *testing.T) {
	registerMacAccentColorDefault()

	var isRed bool
	var aquaName, darkName string
	var aquaR, aquaG, aquaB float64
	var darkR, darkG, darkB float64

	// Check whether the host user explicitly pinned a non-Multicolor global AppleAccentColor.
	out, err := exec.Command("defaults", "read", "-g", "AppleAccentColor").Output()
	globalOverridden := err == nil && strings.TrimSpace(string(out)) != "" && strings.TrimSpace(string(out)) != "0"

	withAutoreleasePool(func() {
		srgb := objcClass("NSColorSpace").Send(objcSel("sRGBColorSpace"))

		readAccentForAppearance := func(name string) (float64, float64, float64) {
			app := objcClass("NSAppearance").Send(objcSel("appearanceNamed:"), nsString(name))
			if app == 0 {
				t.Fatalf("appearanceNamed %q returned nil", name)
			}
			var r, g, b float64
			block := objc.NewBlock(func(_ objc.Block) {
				accent := objcClass("NSColor").Send(objcSel("controlAccentColor")).Send(objcSel("colorUsingColorSpace:"), srgb)
				if accent == 0 {
					return
				}
				r = objc.Send[float64](accent, objcSel("redComponent"))
				g = objc.Send[float64](accent, objcSel("greenComponent"))
				b = objc.Send[float64](accent, objcSel("blueComponent"))
			})
			defer block.Release()
			app.Send(objcSel("performAsCurrentDrawingAppearance:"), block)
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
			"expected red accent in Aqua and DarkAqua after registerMacAccentColorDefault, got %s=(%.2f,%.2f,%.2f) %s=(%.2f,%.2f,%.2f)",
			aquaName, aquaR, aquaG, aquaB,
			darkName, darkR, darkG, darkB,
		)
	}
}

func TestNSStringRoundTrip(t *testing.T) {
	if got := nsStringToGo(0); got != "" {
		t.Fatalf("nsStringToGo(0) = %q, want empty", got)
	}
	for _, want := range []string{"", "Add Photo Folder", "/Users/测试/Desktop/照片 📷"} {
		withAutoreleasePool(func() {
			got := nsStringToGo(nsString(want))
			if got != want {
				t.Fatalf("round-trip %q -> %q", want, got)
			}
		})
	}
}
