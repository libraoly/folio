package native

import "context"

// DirectoryPicker prompts the user to choose a directory using an OS-native dialog.
type DirectoryPicker interface {
	AttachLifecycle()
	Pick(ctx context.Context, title string) (string, error)
	Close()
}
