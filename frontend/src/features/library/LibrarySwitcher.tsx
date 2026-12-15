import { Check, ChevronsUpDown, FolderOpen, Plus, Trash2 } from "@lucide/solid";
import { For, Show } from "solid-js";
import { css } from "styled-system/css";
import { middleTruncate } from "@/lib/text";
import { useLibraryStore, useWorkspaceStore } from "@/stores";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  FolioMark,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
} from "@/ui";

export function LibrarySwitcher() {
  const library = useLibraryStore();
  const workspace = useWorkspaceStore();

  return (
    <div
      data-sidebar-footer="true"
      class={css({
        flexShrink: 0,
        px: "3",
        py: "2",
        borderTop: "hairline",
      })}
    >
      <DropdownMenu placement="top-start" gutter={6} sameWidth>
        <DropdownMenuTrigger
          disabled={!library.wailsConnected()}
          title={library.activeLibrary().dir || library.activeLibrary().name}
          class={css({
            w: "full",
            h: "libTrigger",
            px: "2",
            borderRadius: "control",
            borderWidth: "hairline",
            borderStyle: "solid",
            borderColor: "transparent",
            bg: "transparent",
            color: "fg.default",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "2",
            cursor: "pointer",
            userSelect: "none",
            transitionProperty: "background-color, border-color, transform",
            transitionDuration: "press",
            transitionTimingFunction: "out",
            _hover: {
              bg: "bg.fill",
            },
            _active: {
              transform: "scale(0.985)",
            },
            _focusVisible: {
              outlineStyle: "solid",
              outlineWidth: "selection",
              outlineColor: "accent.default",
              outlineOffset: "0.5",
            },
            _motionReduce: {
              transitionProperty: "background-color, border-color",
              _active: {
                transform: "none",
              },
            },
            "&[data-expanded]": {
              bg: "bg.raised",
              _hover: {
                bg: "bg.raised",
              },
            },
            _disabled: {
              opacity: 0.42,
              cursor: "not-allowed",
              pointerEvents: "none",
            },
          })}
        >
          <span
            class={css({
              display: "inline-flex",
              alignItems: "center",
              gap: "2",
              minW: "0",
            })}
          >
            <FolioMark size={14} class={css({ color: "fg.secondary", flexShrink: 0 })} />
            <span
              class={css({
                textStyle: "control",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              })}
            >
              {middleTruncate(library.activeLibrary().name || "Folio", 20)}
            </span>
          </span>
          <ChevronsUpDown size={13} class={css({ color: "fg.muted", flexShrink: 0 })} />
        </DropdownMenuTrigger>

        <DropdownMenuContent>
          <MenuGroup>
            <MenuGroupLabel>Libraries</MenuGroupLabel>
            <For each={library.registeredLibraries()} keyed={(lib) => lib.dir}>
              {(lib) => (
                <MenuItem
                  onSelect={() => {
                    if (!lib().active) {
                      library.switchLibrary(lib().dir);
                    }
                  }}
                >
                  <span
                    class={css({
                      flex: "1",
                      minW: "0",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    })}
                    title={lib().dir}
                  >
                    {lib().name}
                  </span>
                  <Show when={lib().active}>
                    <span class={css({ color: "accent.default", flexShrink: 0 })}>
                      <Check size={14} />
                    </span>
                  </Show>
                </MenuItem>
              )}
            </For>
          </MenuGroup>

          <MenuSeparator />

          <MenuItem onSelect={() => workspace.setCreateLibOpen(true)}>
            <Plus size={14} />
            New Library…
          </MenuItem>
          <MenuItem onSelect={() => library.openLibraryDialog()}>
            <FolderOpen size={14} />
            Open Library Folder…
          </MenuItem>

          <MenuSeparator />

          <MenuItem tone="danger" onSelect={() => library.purgeCache()}>
            <Trash2 size={14} />
            Purge Thumbnail Cache
          </MenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
