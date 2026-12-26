package native

import "context"

// DirectoryPicker prompts the user to choose a directory or file using an OS-native dialog.
type DirectoryPicker interface {
	AttachLifecycle()
	Invalidate()
	Pick(ctx context.Context, title string) (string, error)
	PickFile(ctx context.Context, title string) (string, error)
	Close()
}
