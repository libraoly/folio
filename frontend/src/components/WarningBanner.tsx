import { AlertTriangle, X } from "@lucide/solid";
import { For, Show } from "solid-js";
import { css } from "styled-system/css";

interface WarningBannerProps {
  warnings: readonly string[];
  onDismiss: () => void;
}

export function WarningBanner(props: WarningBannerProps) {
  return (
    <Show when={props.warnings.length > 0}>
      <div
        role="status"
        class={css({
          px: "4",
          py: "2",
          bg: "status.warnSoft",
          borderBottom: "hairline",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "3",
        })}
      >
        <div class={css({ display: "flex", alignItems: "center", gap: "2", minW: "0", flex: "1" })}>
          <span
            class={css({
              color: "status.warn",
              display: "inline-flex",
              alignItems: "center",
              flexShrink: 0,
            })}
          >
            <AlertTriangle size={15} />
          </span>
          <div class={css({ display: "flex", flexDirection: "column", gap: "0.5", minW: "0" })}>
            <For each={props.warnings}>
              {(warning) => (
                <p
                  class={css({
                    textStyle: "meta",
                    color: "fg.default",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  })}
                  title={warning}
                >
                  {warning}
                </p>
              )}
            </For>
          </div>
        </div>
        <button
          type="button"
          aria-label="Dismiss storage warning"
          onClick={props.onDismiss}
          class={css({
            w: "controlSm",
            h: "controlSm",
            borderRadius: "control",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            color: "fg.secondary",
            cursor: "pointer",
            flexShrink: 0,
            _canHover: {
              bg: "bg.fill",
              color: "fg.default",
            },
          })}
        >
          <X size={14} />
        </button>
      </div>
    </Show>
  );
}
