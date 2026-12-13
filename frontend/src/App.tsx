import { Show, createEffect, createSignal } from "solid-js";
import { css } from "styled-system/css";
import { button } from "styled-system/recipes";
import { TokenGallery, type AppearanceMode } from "./design-system/TokenGallery";

export default function App() {
  const [mode, setMode] = createSignal<AppearanceMode>("dark");
  const [showGallery, setShowGallery] = createSignal(
    new URLSearchParams(window.location.search).get("gallery") === "1",
  );

  createEffect(
    () => mode(),
    (current) => {
      document.documentElement.dataset.theme = current;
    },
  );

  const toggleMode = () => setMode((current) => (current === "dark" ? "light" : "dark"));

  return (
    <Show
      when={!showGallery()}
      fallback={
        <TokenGallery
          mode={mode()}
          onToggleMode={toggleMode}
          onBack={() => setShowGallery(false)}
        />
      }
    >
      <div
        class={css({
          minH: "screen",
          bg: "bg.canvas",
          color: "fg.default",
          display: "flex",
          flexDirection: "column",
        })}
      >
        <header
          class={css({
            h: "topbar",
            px: "4",
            bg: "bg.surface",
            borderBottom: "hairline",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "3",
          })}
        >
          <span class={css({ textStyle: "control", color: "fg.default" })}>Folio</span>
          <div class={css({ display: "flex", alignItems: "center", gap: "2" })}>
            <button
              type="button"
              class={button({ variant: "ghost", size: "sm" })}
              onClick={toggleMode}
            >
              {mode() === "dark" ? "Darkroom" : "Paper Light"}
            </button>
            <button
              type="button"
              class={button({ variant: "secondary", size: "sm" })}
              onClick={() => setShowGallery(true)}
            >
              Design System
            </button>
          </div>
        </header>

        <main
          class={css({
            flex: "1",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            p: "6",
          })}
        >
          <div
            class={css({
              maxW: "modalSm",
              w: "full",
              bg: "bg.surface",
              border: "hairline",
              borderRadius: "modal",
              p: "6",
              display: "flex",
              flexDirection: "column",
              gap: "3",
            })}
          >
            <h1 class={css({ textStyle: "title", color: "fg.default" })}>Folio Darkroom Shell</h1>
            <p class={css({ textStyle: "body", color: "fg.secondary" })}>
              Design tokens and base component recipes are configured under strictTokens mode.
            </p>
            <div class={css({ display: "flex", gap: "2", pt: "1" })}>
              <button
                type="button"
                class={button({ variant: "primary" })}
                onClick={() => setShowGallery(true)}
              >
                Open Design System Gallery
              </button>
            </div>
          </div>
        </main>
      </div>
    </Show>
  );
}
