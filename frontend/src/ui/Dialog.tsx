import * as KobalteDialog from "@kobalte/core/dialog";
import { X } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { dialog } from "styled-system/recipes";
import { Button } from "./Button";

export interface DialogProps {
  open: boolean;
  title: string;
  description?: JSX.Element;
  onOpenChange: (open: boolean) => void;
  children: JSX.Element;
}

export function Dialog(props: DialogProps) {
  const styles = dialog();
  return (
    <KobalteDialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <KobalteDialog.Portal>
        <KobalteDialog.Overlay class={styles.backdrop} />
        <div class={styles.positioner}>
          <KobalteDialog.Content class={styles.content}>
            <div class={styles.header}>
              <KobalteDialog.Title class={styles.title}>{props.title}</KobalteDialog.Title>
              <KobalteDialog.CloseButton
                as={Button}
                variant="ghost"
                size="iconSm"
                aria-label="Close"
              >
                <X size={14} />
              </KobalteDialog.CloseButton>
            </div>

            <Show when={props.description}>
              <KobalteDialog.Description class={styles.description}>
                {props.description}
              </KobalteDialog.Description>
            </Show>

            {props.children}
          </KobalteDialog.Content>
        </div>
      </KobalteDialog.Portal>
    </KobalteDialog.Root>
  );
}

export function DialogFooter(props: { children: JSX.Element }) {
  const styles = dialog();
  return <div class={styles.footer}>{props.children}</div>;
}
