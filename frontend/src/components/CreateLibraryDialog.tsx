import * as Dialog from "@kobalte/core/dialog";
import { X } from "@lucide/solid";
import { createEffect, createSignal } from "solid-js";
import { css } from "styled-system/css";
import { button, dialog } from "styled-system/recipes";

interface CreateLibraryDialogProps {
  open: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (name: string, useCustomDir: boolean) => Promise<void>;
}

export function CreateLibraryDialog(props: CreateLibraryDialogProps) {
  const [name, setName] = createSignal("");
  const [useCustomDir, setUseCustomDir] = createSignal(false);
  const dialogStyles = dialog();

  createEffect(
    () => props.open,
    (isOpen) => {
      if (isOpen) {
        setName("");
        setUseCustomDir(false);
      }
    },
  );

  const handleSubmit = async (e: SubmitEvent) => {
    e.preventDefault();
    const trimmed = name().trim();
    if (!trimmed || props.busy) {
      return;
    }
    await props.onSubmit(trimmed, useCustomDir());
  };

  return (
    <Dialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay class={dialogStyles.backdrop} />
        <div class={dialogStyles.positioner}>
          <Dialog.Content class={dialogStyles.content}>
            <div class={dialogStyles.header}>
              <Dialog.Title class={dialogStyles.title}>Create Library</Dialog.Title>
              <Dialog.CloseButton
                class={button({ variant: "ghost", size: "iconSm" })}
                aria-label="Close"
              >
                <X size={14} />
              </Dialog.CloseButton>
            </div>

            <Dialog.Description class={dialogStyles.description}>
              Each Folio library stores its own SQLite catalog and local thumbnail cache.
            </Dialog.Description>

            <form
              onSubmit={(e) => void handleSubmit(e)}
              class={css({ display: "flex", flexDirection: "column", gap: "4" })}
            >
              <label class={css({ display: "flex", flexDirection: "column", gap: "1.5" })}>
                <span class={css({ textStyle: "meta", color: "fg.secondary" })}>Library Name</span>
                <input
                  type="text"
                  value={name()}
                  onInput={(e) => setName(e.currentTarget.value)}
                  placeholder="e.g. Studio Client Work"
                  autofocus
                  class={css({
                    h: "control",
                    px: "3",
                    bg: "bg.surface",
                    border: "hairline",
                    borderRadius: "control",
                    textStyle: "body",
                    color: "fg.default",
                    _focusVisible: {
                      outlineStyle: "solid",
                      outlineWidth: "selection",
                      outlineColor: "accent.default",
                    },
                  })}
                />
              </label>

              <div class={css({ display: "flex", flexDirection: "column", gap: "2" })}>
                <span class={css({ textStyle: "meta", color: "fg.secondary" })}>Location</span>
                <label
                  class={css({
                    display: "flex",
                    alignItems: "center",
                    gap: "2",
                    cursor: "pointer",
                    textStyle: "control",
                    color: "fg.default",
                  })}
                >
                  <input
                    type="radio"
                    name="lib-location"
                    checked={!useCustomDir()}
                    onChange={() => setUseCustomDir(false)}
                  />
                  <span>Default folder (~/.folio/libraries/)</span>
                </label>
                <label
                  class={css({
                    display: "flex",
                    alignItems: "center",
                    gap: "2",
                    cursor: "pointer",
                    textStyle: "control",
                    color: "fg.default",
                  })}
                >
                  <input
                    type="radio"
                    name="lib-location"
                    checked={useCustomDir()}
                    onChange={() => setUseCustomDir(true)}
                  />
                  <span>Choose custom folder…</span>
                </label>
              </div>

              <div class={dialogStyles.footer}>
                <button
                  type="button"
                  class={button({ variant: "secondary", size: "md" })}
                  onClick={() => props.onOpenChange(false)}
                  disabled={props.busy}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  class={button({ variant: "primary", size: "md" })}
                  disabled={!name().trim() || props.busy}
                >
                  Create Library
                </button>
              </div>
            </form>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
