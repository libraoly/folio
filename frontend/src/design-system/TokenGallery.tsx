import { For, Show, createEffect, createSignal } from "solid-js";
import { css } from "styled-system/css";
import { button, filterChip, navRow } from "styled-system/recipes";
import { FolioMark } from "../components/FolioMark";
import { DESIGN_TOKENS, LAYOUT_SIZES, type TokenEntry } from "./tokens";

export type AppearanceMode = "dark" | "light";

interface TokenGalleryProps {
  mode: AppearanceMode;
  onToggleMode: () => void;
  onBack?: () => void;
}

const GROUPS: ReadonlyArray<{ id: TokenEntry["group"]; label: string }> = [
  { id: "surface", label: "Surface" },
  { id: "text", label: "Text" },
  { id: "border", label: "Border" },
  { id: "accent", label: "Accent" },
  { id: "status", label: "Status" },
  { id: "shadow", label: "Depth" },
  { id: "motion", label: "Motion" },
];

export function TokenGallery(props: TokenGalleryProps) {
  const [resolved, setResolved] = createSignal<Record<string, string>>({});
  const [showBadges, setShowBadges] = createSignal(false);

  const readRuntimeTokens = () => {
    const styles = getComputedStyle(document.documentElement);
    const next: Record<string, string> = {};
    for (const token of DESIGN_TOKENS) {
      next[token.cssVar] = styles.getPropertyValue(token.cssVar).trim() || "—";
    }
    setResolved(next);
  };

  createEffect(
    () => props.mode,
    () => {
      queueMicrotask(readRuntimeTokens);
    },
  );

  return (
    <div
      class={css({
        minH: "screen",
        bg: "bg.canvas",
        color: "fg.default",
        p: "6",
        display: "flex",
        flexDirection: "column",
        gap: "6",
      })}
    >
      <header
        class={css({
          maxW: "contentMax",
          w: "full",
          mx: "auto",
          pb: "4",
          borderBottom: "hairline",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "4",
        })}
      >
        <div class={css({ display: "flex", flexDirection: "column", gap: "1" })}>
          <div class={css({ display: "flex", alignItems: "center", gap: "2" })}>
            <FolioMark size={18} class={css({ color: "fg.default", flexShrink: 0 })} />
            <h1 class={css({ textStyle: "title", color: "fg.default" })}>Folio Design System</h1>
          </div>
          <p class={css({ textStyle: "meta", color: "fg.secondary" })}>
            Runtime Panda CSS semantic tokens and component recipes (strictTokens: true)
          </p>
        </div>

        <div class={css({ display: "flex", alignItems: "center", gap: "2" })}>
          {props.onBack && (
            <button
              type="button"
              class={button({ variant: "ghost", size: "sm" })}
              onClick={props.onBack}
            >
              Back
            </button>
          )}
          <button
            type="button"
            class={button({ variant: "secondary", size: "sm" })}
            onClick={props.onToggleMode}
          >
            Appearance: {props.mode === "dark" ? "Darkroom" : "Paper Light"}
          </button>
          <button type="button" class={button({ variant: "primary", size: "sm" })}>
            Export (12)
          </button>
        </div>
      </header>

      <main
        class={css({
          maxW: "contentMax",
          w: "full",
          mx: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "6",
        })}
      >
        <section class={css({ display: "flex", flexDirection: "column", gap: "3" })}>
          <h2 class={css({ textStyle: "control", color: "fg.default" })}>Core Component Recipes</h2>
          <div
            class={css({
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "4",
            })}
          >
            <div
              class={css({
                bg: "bg.surface",
                border: "hairline",
                borderRadius: "panel",
                p: "4",
                display: "flex",
                flexDirection: "column",
                gap: "3",
              })}
            >
              <span class={css({ textStyle: "meta", color: "fg.muted" })}>
                Buttons and Filter Chips (120ms press, 1px active outline)
              </span>
              <div class={css({ display: "flex", flexWrap: "wrap", gap: "2" })}>
                <button type="button" class={button({ variant: "primary" })}>
                  Export Selected
                </button>
                <button type="button" class={button({ variant: "secondary" })}>
                  Rescan Root
                </button>
                <button
                  type="button"
                  class={button({ variant: "ghost" })}
                  aria-pressed={showBadges() ? "true" : "false"}
                  onClick={() => setShowBadges((v) => !v)}
                >
                  {showBadges() ? "Badges On (J)" : "Pure Canvas (J)"}
                </button>
                <button type="button" class={button({ variant: "danger", size: "sm" })}>
                  Remove Root
                </button>
              </div>
              <div class={css({ display: "flex", flexWrap: "wrap", gap: "1.5" })}>
                <button type="button" class={filterChip()} aria-pressed="true">
                  Pick
                </button>
                <button type="button" class={filterChip()} aria-pressed="true">
                  &gt;= 4 Stars
                </button>
                <button type="button" class={filterChip()}>
                  PNG / RAW
                </button>
              </div>
            </div>

            <div
              class={css({
                bg: "bg.surface",
                border: "hairline",
                borderRadius: "panel",
                p: "4",
                display: "flex",
                flexDirection: "column",
                gap: "1",
              })}
            >
              <span class={css({ textStyle: "meta", color: "fg.muted", pb: "1" })}>
                Sidebar 30px Nav Rows (tabular counts and root status pills)
              </span>
              <div class={navRow()} data-active="true">
                <span>All Photos</span>
                <span class={css({ textStyle: "mono", color: "fg.muted" })}>1,284</span>
              </div>
              <div class={navRow()}>
                <span>Kyoto Winter Walk</span>
                <span
                  class={css({
                    textStyle: "badge",
                    bg: "accent.soft",
                    color: "accent.default",
                    px: "1.5",
                    py: "0.5",
                    borderRadius: "badge",
                  })}
                >
                  B 42
                </span>
              </div>
              <div class={navRow({ tone: "missing" })}>
                <span>Samsung_T7/Finals</span>
                <span
                  class={css({
                    textStyle: "badge",
                    bg: "status.warnSoft",
                    color: "status.warn",
                    px: "1.5",
                    py: "0.5",
                    borderRadius: "badge",
                  })}
                >
                  Missing 2
                </span>
              </div>
              <div class={navRow({ tone: "offline" })}>
                <span>Backup_2025</span>
                <span class={css({ textStyle: "badge", color: "fg.muted" })}>Offline</span>
              </div>
            </div>
          </div>
        </section>

        <section class={css({ display: "flex", flexDirection: "column", gap: "4" })}>
          <h2 class={css({ textStyle: "control", color: "fg.default" })}>
            Runtime Semantic Tokens ({props.mode})
          </h2>
          <div class={css({ display: "flex", flexDirection: "column", gap: "4" })}>
            <For each={GROUPS}>
              {(group) => {
                const items = DESIGN_TOKENS.filter((t) => t.group === group.id);
                return (
                  <div
                    class={css({
                      bg: "bg.surface",
                      border: "hairline",
                      borderRadius: "panel",
                      p: "4",
                      display: "flex",
                      flexDirection: "column",
                      gap: "2",
                    })}
                  >
                    <h3 class={css({ textStyle: "meta", color: "fg.muted" })}>{group.label}</h3>
                    <For each={items}>
                      {(item) => (
                        <div
                          class={css({
                            display: "grid",
                            gridTemplateColumns: "200px 260px 1fr",
                            alignItems: "center",
                            gap: "3",
                            minH: "row",
                            borderBottom: "hairline",
                            _last: { borderBottom: "none" },
                          })}
                        >
                          <span class={css({ textStyle: "mono", color: "fg.default" })}>
                            {item.key}
                          </span>
                          <span
                            class={css({ display: "inline-flex", alignItems: "center", gap: "2" })}
                          >
                            <Show when={item.group !== "motion"}>
                              <span
                                class={css({
                                  w: "swatch",
                                  h: "swatch",
                                  borderRadius: "badge",
                                  border: "hairline",
                                  flexShrink: 0,
                                })}
                                style={{
                                  background:
                                    item.group === "shadow"
                                      ? "var(--colors-bg-float)"
                                      : `var(${item.cssVar})`,
                                  "box-shadow":
                                    item.group === "shadow" ? `var(${item.cssVar})` : "none",
                                }}
                              />
                            </Show>
                            <span class={css({ textStyle: "mono", color: "fg.secondary" })}>
                              {resolved()[item.cssVar] ?? "—"}
                            </span>
                          </span>
                          <span class={css({ textStyle: "meta", color: "fg.secondary" })}>
                            {item.use}
                          </span>
                        </div>
                      )}
                    </For>
                  </div>
                );
              }}
            </For>
          </div>
        </section>

        <section
          class={css({
            bg: "bg.surface",
            border: "hairline",
            borderRadius: "panel",
            p: "4",
            display: "flex",
            flexDirection: "column",
            gap: "2",
          })}
        >
          <h2 class={css({ textStyle: "control", color: "fg.default" })}>Layout Dimensions</h2>
          <For each={LAYOUT_SIZES}>
            {(entry) => (
              <div
                class={css({
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  minH: "row",
                  borderBottom: "hairline",
                  _last: { borderBottom: "none" },
                })}
              >
                <span class={css({ textStyle: "mono", color: "fg.default" })}>{entry.key}</span>
                <span class={css({ textStyle: "meta", color: "fg.secondary" })}>{entry.use}</span>
              </div>
            )}
          </For>
        </section>
      </main>
    </div>
  );
}
