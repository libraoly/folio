import * as DropdownMenu from "@kobalte/core/dropdown-menu";
import * as Slider from "@kobalte/core/slider";
import {
  Check,
  ChevronDown,
  Database,
  FolderOpen,
  FolderPlus,
  Menu,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Trash2,
} from "@lucide/solid";
import { For, Show } from "solid-js";
import { css } from "styled-system/css";
import { button } from "styled-system/recipes";
import type { LibraryDTO } from "../api/folio";
import type { AppearanceMode } from "../design-system/TokenGallery";
import { middleTruncate } from "../grid/justifiedLayout";

interface TopBarProps {
  activeLibrary: LibraryDTO;
  libraries: readonly LibraryDTO[];
  viewTitle: string;
  photoCount: number;
  scanning: boolean;
  hasRoots: boolean;
  wailsConnected: boolean;
  busy: boolean;
  targetRowHeight: number;
  showBadges: boolean;
  mode: AppearanceMode;
  onToggleSidebar: () => void;
  onSwitchLibrary: (dir: string) => void;
  onOpenCreateLibrary: () => void;
  onOpenLibraryDialog: () => void;
  onPurgeCache: () => void;
  onAddFolder: () => void;
  onRescanAll: () => void;
  onChangeRowHeight: (height: number) => void;
  onToggleBadges: () => void;
  onToggleMode: () => void;
  onOpenGallery: () => void;
}

const popContentClass = css({
  minW: "menuMin",
  maxH: "menuMaxH",
  overflowY: "auto",
  bg: "bg.float",
  border: "floatTop",
  borderRadius: "panel",
  boxShadow: "float",
  p: "1",
  zIndex: "popover",
  display: "flex",
  flexDirection: "column",
  gap: "0.5",
});

const popItemClass = css({
  h: "row",
  px: "2",
  borderRadius: "control",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "2",
  textStyle: "control",
  color: "fg.default",
  cursor: "pointer",
  userSelect: "none",
  outline: "none",
  "&[data-highlighted]": {
    bg: "bg.fill",
  },
});

export function TopBar(props: TopBarProps) {
  return (
    <header
      style={{ "--wails-draggable": "drag" }}
      class={css({
        h: "topbar",
        flexShrink: 0,
        bg: "bg.surface",
        borderBottom: "hairline",
        px: "3",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "3",
        zIndex: "sticky",
        userSelect: "none",
      })}
    >
      <div
        style={{ "--wails-draggable": "no-drag" }}
        class={css({
          display: "flex",
          alignItems: "center",
          gap: "2",
          minW: "0",
        })}
      >
        {/* Leave room for macOS hidden-inset traffic lights */}
        <div
          style={{ "--wails-draggable": "drag" }}
          class={css({ w: "trafficLights", h: "control", flexShrink: 0 })}
        />

        <button
          type="button"
          aria-label="Toggle folder sidebar"
          onClick={props.onToggleSidebar}
          class={css({
            display: { base: "none", _compactSidebar: "inline-flex" },
            w: "controlSm",
            h: "controlSm",
            borderRadius: "control",
            alignItems: "center",
            justifyContent: "center",
            color: "fg.secondary",
            cursor: "pointer",
            _canHover: { bg: "bg.fill", color: "fg.default" },
          })}
        >
          <Menu size={15} />
        </button>

        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            class={button({ variant: "ghost", size: "sm" })}
            disabled={!props.wailsConnected}
            title={props.activeLibrary.dir || props.activeLibrary.name}
          >
            <Database size={14} />
            <span class={css({ maxW: "sidebar", overflow: "hidden", textOverflow: "ellipsis" })}>
              {middleTruncate(props.activeLibrary.name || "Folio", 24)}
            </span>
            <ChevronDown size={13} />
          </DropdownMenu.Trigger>

          <DropdownMenu.Portal>
            <DropdownMenu.Content class={popContentClass}>
              <DropdownMenu.Group>
                <DropdownMenu.GroupLabel
                  class={css({ px: "2", py: "1", textStyle: "badge", color: "fg.muted" })}
                >
                  Libraries
                </DropdownMenu.GroupLabel>
                <For each={props.libraries}>
                  {(lib) => (
                    <DropdownMenu.Item
                      class={popItemClass}
                      onSelect={() => {
                        if (!lib.active) {
                          props.onSwitchLibrary(lib.dir);
                        }
                      }}
                    >
                      <span
                        class={css({
                          minW: "0",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        })}
                        title={lib.dir}
                      >
                        {lib.name}
                      </span>
                      <Show when={lib.active}>
                        <span class={css({ color: "accent.default", flexShrink: 0 })}>
                          <Check size={14} />
                        </span>
                      </Show>
                    </DropdownMenu.Item>
                  )}
                </For>
              </DropdownMenu.Group>

              <DropdownMenu.Separator class={css({ h: "0", my: "1", borderTop: "hairline" })} />

              <DropdownMenu.Item class={popItemClass} onSelect={props.onOpenCreateLibrary}>
                <span class={css({ display: "inline-flex", alignItems: "center", gap: "2" })}>
                  <Plus size={14} />
                  New Library…
                </span>
              </DropdownMenu.Item>
              <DropdownMenu.Item class={popItemClass} onSelect={props.onOpenLibraryDialog}>
                <span class={css({ display: "inline-flex", alignItems: "center", gap: "2" })}>
                  <FolderOpen size={14} />
                  Open Library Folder…
                </span>
              </DropdownMenu.Item>

              <DropdownMenu.Separator class={css({ h: "0", my: "1", borderTop: "hairline" })} />

              <DropdownMenu.Item class={popItemClass} onSelect={props.onPurgeCache}>
                <span class={css({ display: "inline-flex", alignItems: "center", gap: "2" })}>
                  <Trash2 size={14} />
                  Purge Thumbnail Cache
                </span>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        <div
          class={css({
            display: { base: "flex", _compactSidebar: "none" },
            alignItems: "center",
            gap: "2",
            pl: "2",
            borderLeft: "hairline",
            minW: "0",
          })}
        >
          <span
            class={css({
              textStyle: "control",
              color: "fg.default",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            })}
          >
            {props.viewTitle}
          </span>
          <span class={css({ textStyle: "mono", color: "fg.muted", whiteSpace: "nowrap" })}>
            {props.photoCount}
          </span>
          <Show when={props.scanning}>
            <span
              class={css({
                display: "inline-flex",
                alignItems: "center",
                gap: "1",
                px: "1.5",
                py: "0.5",
                borderRadius: "badge",
                bg: "bg.fill",
                textStyle: "badge",
                color: "fg.secondary",
              })}
            >
              Indexing…
            </span>
          </Show>
        </div>
      </div>

      <div
        style={{ "--wails-draggable": "no-drag" }}
        class={css({
          display: "flex",
          alignItems: "center",
          gap: "2",
          flexShrink: 0,
        })}
      >
        <div
          class={css({
            display: { base: "flex", _compactSidebar: "none" },
            alignItems: "center",
            gap: "2",
            px: "2",
          })}
          title={`Row height ${props.targetRowHeight}px`}
        >
          <SlidersHorizontal size={13} class={css({ color: "fg.muted", flexShrink: 0 })} />
          <Slider.Root
            value={[props.targetRowHeight]}
            onChange={(values) => {
              if (values.length > 0) {
                props.onChangeRowHeight(values[0]);
              }
            }}
            minValue={140}
            maxValue={360}
            step={10}
            aria-label="Grid thumbnail size"
            class={css({
              position: "relative",
              display: "flex",
              alignItems: "center",
              w: "sliderWidth",
              h: "controlSm",
              userSelect: "none",
              touchAction: "none",
            })}
          >
            <Slider.Track
              class={css({
                position: "relative",
                w: "full",
                h: "sliderTrack",
                borderRadius: "full",
                bg: "bg.fill",
              })}
            >
              <Slider.Fill
                class={css({
                  position: "absolute",
                  h: "full",
                  borderRadius: "full",
                  bg: "fg.secondary",
                })}
              />
              <Slider.Thumb
                class={css({
                  display: "block",
                  w: "sliderThumb",
                  h: "sliderThumb",
                  borderRadius: "full",
                  bg: "fg.default",
                  border: "hairline",
                  cursor: "pointer",
                  _focusVisible: {
                    outlineStyle: "solid",
                    outlineWidth: "selection",
                    outlineColor: "accent.default",
                  },
                })}
              >
                <Slider.Input />
              </Slider.Thumb>
            </Slider.Track>
          </Slider.Root>
        </div>

        <button
          type="button"
          class={button({ variant: "ghost", size: "sm" })}
          aria-pressed={props.showBadges ? "true" : "false"}
          onClick={props.onToggleBadges}
          title="Toggle corner badges (J)"
        >
          Badges (J)
        </button>

        <button
          type="button"
          class={button({ variant: "secondary", size: "sm" })}
          disabled={!props.wailsConnected || !props.hasRoots || props.scanning}
          onClick={props.onRescanAll}
          title="Rescan folders"
        >
          <RefreshCw size={13} />
          <span class={css({ display: { base: "inline", _compactSidebar: "none" } })}>Rescan</span>
        </button>

        <button
          type="button"
          class={button({ variant: props.hasRoots ? "primary" : "secondary", size: "sm" })}
          disabled={!props.wailsConnected || props.busy}
          onClick={props.onAddFolder}
        >
          <FolderPlus size={14} />
          <span>Add Folder</span>
        </button>

        <button
          type="button"
          class={button({ variant: "ghost", size: "iconSm" })}
          onClick={props.onToggleMode}
          aria-label="Toggle Darkroom / Paper Light theme"
          title={props.mode === "dark" ? "Switch to Paper Light" : "Switch to Darkroom"}
        >
          <Show when={props.mode === "dark"} fallback={<Moon size={14} />}>
            <Sun size={14} />
          </Show>
        </button>

        <button
          type="button"
          class={button({ variant: "ghost", size: "iconSm" })}
          onClick={props.onOpenGallery}
          aria-label="Open Design System Gallery"
          title="Design System Tokens"
        >
          <Palette size={14} />
        </button>
      </div>
    </header>
  );
}
