package native_test

import (
	"context"
	"errors"
	"testing"

	"folio/internal/desktop/native"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestDirectoryPickerUnavailableAndPreCanceledContext(t *testing.T) {
	t.Run("nil app returns error on Pick and PickFile", func(t *testing.T) {
		picker := native.NewDirectoryPicker(nil, nil)
		if _, err := picker.Pick(context.Background(), "Pick Folder"); err == nil {
			t.Fatal("expected error for nil app on Pick")
		}
		if _, err := picker.PickFile(context.Background(), "Pick File"); err == nil {
			t.Fatal("expected error for nil app on PickFile")
		}
	})

	t.Run("pre-canceled context returns context.Canceled", func(t *testing.T) {
		picker := native.NewDirectoryPicker(new(application.App), nil)
		ctx, cancel := context.WithCancel(context.Background())
		cancel()

		if chosen, err := picker.Pick(ctx, "Pick Folder"); !errors.Is(err, context.Canceled) || chosen != "" {
			t.Fatalf("Pick got chosen=%q err=%v, want empty context.Canceled", chosen, err)
		}
		if chosen, err := picker.PickFile(ctx, "Pick File"); !errors.Is(err, context.Canceled) || chosen != "" {
			t.Fatalf("PickFile got chosen=%q err=%v, want empty context.Canceled", chosen, err)
		}
	})
}
