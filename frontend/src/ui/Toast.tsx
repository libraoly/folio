import * as KobalteToast from "@kobalte/core/toast";
import { X } from "@lucide/solid";
import { createEffect, createSignal, onCleanup } from "solid-js";
import { toast } from "styled-system/recipes";
import { token } from "styled-system/tokens";
import { Button } from "./Button";

export type ToastTone = "default" | "error" | "warn" | "success";

export interface ToastRegionProps {
  topInset?: number;
}

export function ToastRegion(props: ToastRegionProps) {
  const styles = toast();
  return (
    <KobalteToast.Region
      class={styles.region}
      style={
        props.topInset === undefined
          ? undefined
          : { top: `calc(${props.topInset}px + ${token.var("spacing.4")})` }
      }
    >
      <KobalteToast.List class={styles.list} />
    </KobalteToast.Region>
  );
}

export interface ToastProps {
  message: string | null;
  tone?: ToastTone;
  dismissLabel?: string;
  onDismiss: () => void;
}

// Bridges a controlled message into Kobalte's imperative toaster so stores keep owning the
// notice state; the toast stays until the user closes it.
export function Toast(props: ToastProps) {
  const [shownMessage, setShownMessage] = createSignal("");
  let activeId: number | undefined;

  const dismissActive = () => {
    if (activeId !== undefined) {
      const id = activeId;
      activeId = undefined;
      KobalteToast.toaster.dismiss(id);
    }
  };

  const renderToast = (toastProps: { toastId: number }) => {
    onCleanup(() => {
      if (activeId === toastProps.toastId) {
        activeId = undefined;
        props.onDismiss();
      }
    });
    const styles = () => toast({ tone: props.tone ?? "default" });
    return (
      <KobalteToast.Root
        toastId={toastProps.toastId}
        persistent
        priority={props.tone === "error" ? "high" : "low"}
        class={styles().root}
      >
        <KobalteToast.Title class={styles().message}>{shownMessage()}</KobalteToast.Title>
        <KobalteToast.CloseButton
          as={Button}
          variant="ghost"
          size="iconXs"
          aria-label={props.dismissLabel ?? "Dismiss notice"}
        >
          <X size={13} />
        </KobalteToast.CloseButton>
      </KobalteToast.Root>
    );
  };

  createEffect(
    () => props.message,
    (message) => {
      if (message) {
        setShownMessage(message);
        activeId ??= KobalteToast.toaster.show(renderToast);
        return;
      }
      dismissActive();
    },
  );

  onCleanup(dismissActive);

  return null;
}
