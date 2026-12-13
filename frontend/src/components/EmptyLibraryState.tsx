import { FolderPlus } from "@lucide/solid";
import { css } from "styled-system/css";
import { button } from "styled-system/recipes";

interface EmptyLibraryStateProps {
  libraryName: string;
  wailsConnected: boolean;
  busy: boolean;
  onAddFolder: () => void;
}

export function EmptyLibraryState(props: EmptyLibraryStateProps) {
  return (
    <div
      class={css({
        flex: "1",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        p: "6",
        bg: "bg.canvas",
      })}
    >
      <div
        class={css({
          w: "full",
          maxW: "modalSm",
          bg: "bg.surface",
          border: "hairline",
          borderRadius: "modal",
          p: "6",
          display: "flex",
          flexDirection: "column",
          gap: "3",
        })}
      >
        <div
          class={css({ display: "flex", alignItems: "center", gap: "2", color: "fg.secondary" })}
        >
          <FolderPlus size={18} />
          <span class={css({ textStyle: "meta", color: "fg.secondary" })}>
            {props.libraryName || "Folio Library"}
          </span>
        </div>

        <h1 class={css({ textStyle: "title", color: "fg.default" })}>Add Your Photo Folders</h1>
        <p class={css({ textStyle: "body", color: "fg.secondary" })}>
          Folio indexes JPEG, 16-bit PNG, HEIC, TIFF, and RAW files in place without moving or
          modifying your originals.
        </p>

        {!props.wailsConnected && (
          <p class={css({ textStyle: "meta", color: "status.warn" })}>
            Desktop backend unavailable outside the Folio Wails shell. Token Gallery remains
            accessible from the top bar.
          </p>
        )}

        <div class={css({ display: "flex", alignItems: "center", gap: "2", pt: "2" })}>
          <button
            type="button"
            class={button({ variant: "primary", size: "md" })}
            onClick={props.onAddFolder}
            disabled={props.busy || !props.wailsConnected}
          >
            Add Photo Folder…
          </button>
        </div>
      </div>
    </div>
  );
}
