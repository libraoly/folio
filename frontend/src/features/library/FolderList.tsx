import {
  Ellipsis,
  Folder,
  FolderPlus,
  HardDrive,
  Images,
  LoaderCircle,
  RefreshCw,
  Trash2,
} from "@lucide/solid";
import { createSignal, For, Show } from "solid-js";
import { css, cx } from "styled-system/css";
import { navRow } from "styled-system/recipes";
import { middleTruncate } from "@/lib/text";
import { useLibraryStore, useWorkspaceStore, type RootDTO } from "@/stores";
import {
  Badge,
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  MenuItem,
  MenuSeparator,
} from "@/ui";

export interface FolderListProps {
  onRequestRemove: (root: RootDTO) => void;
}

export function FolderList(props: FolderListProps) {
  const library = useLibraryStore();
  const workspace = useWorkspaceStore();

  const renderRootMenuItems = (root: () => RootDTO) => (
    <>
      <MenuItem disabled={root().scanning} onSelect={() => library.rescan([root().id])}>
        <RefreshCw size={14} />
        Rescan Folder
      </MenuItem>
      <MenuItem
        disabled={root().status === "offline" || root().scanning || root().prewarming}
        onSelect={() => library.prewarmRoot(root().id)}
      >
        <Images size={14} />
        Pre-generate Thumbnails
      </MenuItem>
      <MenuItem onSelect={() => library.relocateRoot(root().id)}>
        <HardDrive size={14} />
        Relocate Folder…
      </MenuItem>
      <MenuSeparator />
      <MenuItem tone="danger" onSelect={() => props.onRequestRemove(root())}>
        <Trash2 size={14} />
        Remove Folder…
      </MenuItem>
    </>
  );

  return (
    <section class={css({ display: "flex", flexDirection: "column", gap: "1", minW: "0" })}>
      <div
        class={css({
          h: "swatch",
          pl: "2",
          pr: "0",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "2",
        })}
      >
        <span
          class={css({
            textStyle: "meta",
            fontWeight: "medium",
            color: "fg.muted",
          })}
        >
          Folders
        </span>
        <Button
          variant="ghost"
          size="iconXs"
          aria-label="Add photo folder"
          aria-busy={library.addingRoot() ? "true" : undefined}
          title={library.addingRoot() ? "Opening folder picker…" : "Add photo folder"}
          disabled={!library.wailsConnected() || library.busy() || library.addingRoot()}
          onClick={() => library.addRoot()}
        >
          <Show when={library.addingRoot()} fallback={<FolderPlus size={14} />}>
            <LoaderCircle
              size={14}
              aria-hidden="true"
              data-add-folder-spinner="true"
              class={css({
                animation: "spin",
                _motionReduce: { animation: "none" },
              })}
            />
          </Show>
        </Button>
      </div>

      <Show
        when={library.activeRoots().length > 0}
        fallback={
          <p class={css({ px: "2", py: "1", textStyle: "meta", color: "fg.muted" })}>
            No folders linked yet.
          </p>
        }
      >
        <div class={css({ display: "flex", flexDirection: "column", gap: "0.5", minW: "0" })}>
          <For each={library.activeRoots()} keyed={(root) => root.id}>
            {(root) => {
              const [menuOpen, setMenuOpen] = createSignal(false);
              const isOffline = () => root().status === "offline";
              const isActive = () => library.selectedRootId() === root().id;
              return (
                <ContextMenu>
                  <ContextMenuTrigger
                    data-folder-row="true"
                    data-active={isActive() ? "true" : "false"}
                    data-menu-open={menuOpen() ? "true" : "false"}
                    class={cx(
                      navRow({ tone: isOffline() ? "offline" : "default" }),
                      css({ gap: "1.5" }),
                    )}
                  >
                    <Button
                      unstyled
                      data-active={isActive() ? "true" : "false"}
                      aria-current={isActive() ? "page" : undefined}
                      data-offline={isOffline() ? "true" : "false"}
                      title={root().absPath}
                      onClick={() => {
                        library.selectRoot(root().id);
                        workspace.closeDrawer();
                      }}
                      class={css({
                        flex: "1",
                        minW: "0",
                        h: "full",
                        display: "flex",
                        alignItems: "center",
                        gap: "2",
                        bg: "transparent",
                        border: "none",
                        p: "0",
                        cursor: "pointer",
                        fontFamily: "inherit",
                        fontSize: "inherit",
                        lineHeight: "inherit",
                        fontWeight: "inherit",
                        color: "inherit",
                        textAlign: "left",
                        borderRadius: "control",
                        _focusVisible: {
                          outlineStyle: "solid",
                          outlineWidth: "selection",
                          outlineColor: "accent.default",
                          outlineOffset: "0.5",
                        },
                      })}
                    >
                      <Show
                        when={!isOffline() && root().scanning}
                        fallback={
                          <Show
                            when={isOffline()}
                            fallback={<Folder size={15} class={css({ flexShrink: 0 })} />}
                          >
                            <HardDrive size={15} class={css({ flexShrink: 0 })} />
                          </Show>
                        }
                      >
                        <RefreshCw
                          size={15}
                          aria-label={`Scanning ${root().label}`}
                          class={css({
                            flexShrink: 0,
                            animation: "spin",
                            _motionReduce: { animation: "none" },
                          })}
                        />
                      </Show>
                      <span
                        class={css({
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          minW: "0",
                        })}
                      >
                        {middleTruncate(root().label || root().absPath, 18)}
                      </span>
                    </Button>

                    <div
                      class={css({
                        display: "flex",
                        alignItems: "center",
                        gap: "1",
                        flexShrink: 0,
                      })}
                    >
                      <Show when={isOffline()}>
                        <Badge>Offline</Badge>
                      </Show>
                      <Show when={root().missingCount > 0}>
                        <Badge
                          tone="warn"
                          title={`${root().missingCount} missing photos in this folder`}
                        >
                          {root().missingCount}
                        </Badge>
                      </Show>

                      <div
                        class={css({
                          position: "relative",
                          minW: "swatch",
                          h: "swatch",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "flex-end",
                          flexShrink: 0,
                        })}
                      >
                        <span
                          class={css({
                            textStyle: "mono",
                            color: "fg.muted",
                            opacity: 1,
                            transitionProperty: "opacity",
                            transitionDuration: "instant",
                            "[data-folder-row='true'][data-menu-open='true'] &": {
                              opacity: 0,
                            },
                            "[data-folder-row='true']:focus-within &": {
                              opacity: 0,
                            },
                            _canHover: {
                              "[data-folder-row='true']:hover &": {
                                opacity: 0,
                              },
                            },
                          })}
                        >
                          {root().onlineCount}
                        </span>

                        <span
                          class={css({
                            position: "absolute",
                            inset: "0",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "flex-end",
                            opacity: 0,
                            pointerEvents: "none",
                            transitionProperty: "opacity",
                            transitionDuration: "instant",
                            "[data-folder-row='true'][data-menu-open='true'] &": {
                              opacity: 1,
                              pointerEvents: "auto",
                            },
                            "[data-folder-row='true']:focus-within &": {
                              opacity: 1,
                              pointerEvents: "auto",
                            },
                            _canHover: {
                              "[data-folder-row='true']:hover &": {
                                opacity: 1,
                                pointerEvents: "auto",
                              },
                            },
                          })}
                        >
                          <DropdownMenu open={menuOpen()} onOpenChange={setMenuOpen}>
                            <DropdownMenuTrigger
                              as={Button}
                              variant="ghost"
                              size="iconXs"
                              aria-label={`Actions for ${root().label}`}
                            >
                              <Ellipsis size={13} />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent>{renderRootMenuItems(root)}</DropdownMenuContent>
                          </DropdownMenu>
                        </span>
                      </div>
                    </div>
                  </ContextMenuTrigger>

                  <ContextMenuContent>{renderRootMenuItems(root)}</ContextMenuContent>
                </ContextMenu>
              );
            }}
          </For>
        </div>
      </Show>
    </section>
  );
}
