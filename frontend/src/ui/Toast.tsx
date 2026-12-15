import { X } from "@lucide/solid";
import { createMemo, Show } from "solid-js";
import { toast } from "styled-system/recipes";
import { Button } from "./Button";

export type ToastTone = "default" | "error" | "warn" | "success";

export interface ToastProps {
  message: string | null;
  tone?: ToastTone;
  dismissLabel?: string;
  onDismiss: () => void;
}

export function Toast(props: ToastProps) {
  const styles = createMemo(() => toast({ tone: props.tone ?? "default" }));
  return (
    <Show when={props.message}>
      {(msg) => (
        <div role="alert" class={styles().root}>
          <span class={styles().message}>{msg()}</span>
          <Button
            variant="ghost"
            size="iconXs"
            aria-label={props.dismissLabel ?? "Dismiss notice"}
            onClick={props.onDismiss}
          >
            <X size={13} />
          </Button>
        </div>
      )}
    </Show>
  );
}
