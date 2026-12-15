import * as KobalteAlertDialog from "@kobalte/core/alert-dialog";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { dialog } from "styled-system/recipes";
import { Button } from "./Button";

export interface AlertDialogProps {
  open: boolean;
  title: string;
  description?: JSX.Element;
  cancelLabel?: string;
  cancelDisabled?: boolean;
  onOpenChange: (open: boolean) => void;
  action: JSX.Element;
  children?: JSX.Element;
}

export function AlertDialog(props: AlertDialogProps) {
  const styles = dialog();
  return (
    <KobalteAlertDialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <KobalteAlertDialog.Portal>
        <KobalteAlertDialog.Overlay class={styles.backdrop} />
        <div class={styles.positioner}>
          <KobalteAlertDialog.Content class={styles.content}>
            <KobalteAlertDialog.Title class={styles.title}>{props.title}</KobalteAlertDialog.Title>
            <Show when={props.description}>
              <KobalteAlertDialog.Description class={styles.description}>
                {props.description}
              </KobalteAlertDialog.Description>
            </Show>

            {props.children}

            <div class={styles.footer}>
              <KobalteAlertDialog.CloseButton
                as={Button}
                variant="secondary"
                size="md"
                disabled={props.cancelDisabled}
              >
                {props.cancelLabel ?? "Cancel"}
              </KobalteAlertDialog.CloseButton>
              {props.action}
            </div>
          </KobalteAlertDialog.Content>
        </div>
      </KobalteAlertDialog.Portal>
    </KobalteAlertDialog.Root>
  );
}
