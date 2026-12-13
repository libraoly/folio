import * as Dialog from "@kobalte/core/dialog";
import { X } from "@lucide/solid";
import { createEffect, createSignal } from "solid-js";
import { css } from "styled-system/css";
import { button } from "styled-system/recipes";

interface CreateLibraryDialogProps {
  open: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (name: string, useCustomDir: boolean) => Promise<void>;
}

export function CreateLibraryDialog(props: CreateLibraryDialogProps) {
  const [name, setName] = createSignal("");
  const [useCustomDir, setUseCustomDir] = createSignal(false);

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
        <Dialog.Overlay
          class={css({
            position: "fixed",
            inset: "0",
            bg: "bg.scrim",
            zIndex: "modal",
          })}
        />
        <div
          class={css({
            position: "fixed",
            inset: "0",
            zIndex: "modal",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            p: "4",
          })}
        >
          <Dialog.Content
            class={css({
              w: "full",
              maxW: "modalSm",
              bg: "bg.float",
              border: "floatTop",
              borderRadius: "modal",
              boxShadow: "float",
              p: "6",
              display: "flex",
              flexDirection: "column",
              gap: "4",
            })}
          >
            <div
              class={css({
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "3",
              })}
            >
              <Dialog.Title class={css({ textStyle: "title", color: "fg.default" })}>
                Create Library
              </Dialog.Title>
              <Dialog.CloseButton
                class={button({ variant: "ghost", size: "iconSm" })}
                aria-label="Close"
              >
                <X size={14} />
              </Dialog.CloseButton>
            </div>

            <Dialog.Description class={css({ textStyle: "body", color: "fg.secondary" })}>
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

              <div class={css({ display: "flex", justifyContent: "flex-end", gap: "2", pt: "1" })}>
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
