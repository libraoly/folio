import { AlertTriangle, X } from "@lucide/solid";
import { For, Show } from "solid-js";
import { css } from "styled-system/css";
import { button } from "styled-system/recipes";

interface WarningBannerProps {
  warnings: readonly string[];
  onDismiss: () => void;
}

export function WarningBanner(props: WarningBannerProps) {
  return (
    <Show when={props.warnings.length > 0}>
      <div
        data-theme-surface="true"
        class={css({
          pointerEvents: "auto",
          bg: "bg.chrome",
          backdropFilter: "auto",
          backdropBlur: "chrome",
          borderBottom: "hairline",
          _reducedTransparency: {
            bg: "bg.surface",
            backdropBlur: "none",
          },
        })}
      >
        <div
          role="status"
          class={css({
            px: "4",
            py: "2",
            bg: "status.warnSoft",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "3",
            opacity: 1,
            transitionProperty: "opacity",
            transitionDuration: "popover",
            transitionTimingFunction: "out",
            _starting: {
              opacity: 0,
            },
          })}
        >
          <div
            class={css({ display: "flex", alignItems: "center", gap: "2", minW: "0", flex: "1" })}
          >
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
            class={button({ variant: "ghost", size: "iconSm" })}
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </Show>
  );
}
