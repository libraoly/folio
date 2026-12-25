package desktop

import (
	"runtime"
	"runtime/debug"
	"strings"
)

// Build-time variables optionally overridden via -ldflags -X.
var (
	AppVersion = "0.6.1"
	GitCommit  = "dev"
)

// BuildMetadata summarizes application version, toolchain, and media backend details.
type BuildMetadata struct {
	Version      string
	Commit       string
	GoVersion    string
	OS           string
	Arch         string
	MediaBackend string
}

// CurrentBuildMetadata returns resolved version and runtime platform diagnostics.
func CurrentBuildMetadata() BuildMetadata {
	commit := strings.TrimSpace(GitCommit)
	if commit == "" || commit == "dev" {
		if info, ok := debug.ReadBuildInfo(); ok {
			for _, setting := range info.Settings {
				if setting.Key == "vcs.revision" && len(setting.Value) > 0 {
					if len(setting.Value) > 7 {
						commit = setting.Value[:7]
					} else {
						commit = setting.Value
					}
					break
				}
			}
		}
	}
	if commit == "" {
		commit = "dev"
	}

	version := strings.TrimSpace(AppVersion)
	if version == "" {
		version = "0.6.1"
	}

	backend := "Pure Go"
	if runtime.GOOS == "darwin" {
		backend = "macOS ImageIO / CoreGraphics (purego)"
	}

	return BuildMetadata{
		Version:      version,
		Commit:       commit,
		GoVersion:    runtime.Version(),
		OS:           runtime.GOOS,
		Arch:         runtime.GOARCH,
		MediaBackend: backend,
	}
}
