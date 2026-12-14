import * as AlertDialog from "@kobalte/core/alert-dialog";
import * as DropdownMenu from "@kobalte/core/dropdown-menu";
import {
  Check,
  ChevronsUpDown,
  Database,
  Ellipsis,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Images,
  PanelLeft,
  Plus,
  RefreshCw,
  Trash2,
} from "@lucide/solid";
import { createSignal, For, Show } from "solid-js";
import { css } from "styled-system/css";
import { button, navRow } from "styled-system/recipes";
import type { LibraryDTO, RootDTO } from "../api/folio";
import { middleTruncate } from "../grid/justifiedLayout";

interface SidebarProps {
  open: boolean;
  isCompact: boolean;
  collapsed: boolean;
  showTrafficLightInset: boolean;
  windowFocused: boolean;
  activeLibrary: LibraryDTO;
  libraries: readonly LibraryDTO[];
  roots: readonly RootDTO[];
  totalOnline: number;
  totalMissing: number;
  selectedRootId: number;
  wailsConnected: boolean;
  scanning: boolean;
  onClose: () => void;
  onToggleCollapse: () => void;
  onSwitchLibrary: (dir: string) => void;
  onOpenCreateLibrary: () => void;
  onOpenLibraryDialog: () => void;
  onPurgeCache: () => void;
  onSelectRoot: (rootID: number) => void;
  onAddRoot: () => void;
  onRescanRoot: (rootID: number) => void;
  onRelocateRoot: (rootID: number) => void;
  onRemoveRoot: (rootID: number) => Promise<void>;
}

const menuContentClass = css({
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

const menuItemClass = css({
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

const menuActionItemClass = css({
  h: "row",
  px: "2",
  borderRadius: "control",
  display: "flex",
  alignItems: "center",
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

const menuDangerClass = css({
  h: "row",
  px: "2",
  borderRadius: "control",
  display: "flex",
  alignItems: "center",
  gap: "2",
  textStyle: "control",
  color: "status.reject",
  cursor: "pointer",
  userSelect: "none",
  outline: "none",
  "&[data-highlighted]": {
    bg: "status.rejectSoft",
  },
});

export function Sidebar(props: SidebarProps) {
  const [confirmRoot, setConfirmRoot] = createSignal<RootDTO | null>(null);
  const [removing, setRemoving] = createSignal(false);

  const isVisible = () => (props.isCompact ? props.open : !props.collapsed);

  const handleConfirmRemove = async () => {
    const target = confirmRoot();
    if (!target || removing()) {
      return;
    }
    setRemoving(true);
    try {
      await props.onRemoveRoot(target.id);
      setConfirmRoot(null);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <>
      <Show when={props.isCompact && props.open}>
        <div
          onClick={props.onClose}
          class={css({
            position: "fixed",
            inset: "0",
            bg: "bg.scrim",
            zIndex: "drawer",
          })}
        />
      </Show>

      <Show when={isVisible()}>
        <aside
          aria-label="Library Navigation"
          data-window-focused={props.windowFocused ? "true" : "false"}
          data-compact={props.isCompact ? "true" : "false"}
          class={css({
            w: "sidebar",
            h: "full",
            flexShrink: 0,
            bg: "bg.surface",
            borderRight: "hairline",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            userSelect: "none",
            "&[data-compact='true']": {
              position: "fixed",
              top: "0",
              bottom: "0",
              left: "0",
              zIndex: "drawer",
              boxShadow: "float",
            },
            "&[data-window-focused='false'] [data-sidebar-header='true'] > *": {
              opacity: 0.6,
            },
          })}
        >
          <div
            data-sidebar-header="true"
            style={{ "--wails-draggable": "drag" }}
            class={css({
              h: "topbar",
              flexShrink: 0,
              px: "3",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "2",
            })}
          >
            <Show
              when={props.showTrafficLightInset}
              fallback={
                <span class={css({ textStyle: "control", color: "fg.muted", pl: "1" })}>Folio</span>
              }
            >
              <div
                data-traffic-lights-spacer="true"
                class={css({ w: "trafficLights", h: "controlSm", flexShrink: 0 })}
              />
            </Show>

            <button
              type="button"
              style={{ "--wails-draggable": "no-drag" }}
              aria-label="Toggle sidebar"
              title="Toggle sidebar (⌘\)"
              onClick={() => (props.isCompact ? props.onClose() : props.onToggleCollapse())}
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
                _canHover: { bg: "bg.fill", color: "fg.default" },
              })}
            >
              <PanelLeft size={15} />
            </button>
          </div>

          <div
            class={css({
              flex: "1",
              minH: "0",
              overflowY: "auto",
              px: "3",
              pt: "2",
              pb: "3",
              display: "flex",
              flexDirection: "column",
              gap: "4",
            })}
          >
            <section class={css({ display: "flex", flexDirection: "column", gap: "1" })}>
              <span
                class={css({
                  px: "2",
                  textStyle: "badge",
                  letterSpacing: "kicker",
                  textTransform: "uppercase",
                  color: "fg.muted",
                })}
              >
                Catalog
              </span>

              <button
                type="button"
                class={navRow()}
                data-active={props.selectedRootId === 0 ? "true" : "false"}
                onClick={() => {
                  props.onSelectRoot(0);
                  props.onClose();
                }}
              >
                <span
                  class={css({ display: "inline-flex", alignItems: "center", gap: "2", minW: "0" })}
                >
                  <Images size={15} class={css({ flexShrink: 0 })} />
                  <span
                    class={css({
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    })}
                  >
                    All Photos
                  </span>
                </span>
                <span
                  class={css({
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "1.5",
                    flexShrink: 0,
                  })}
                >
                  <Show when={props.totalMissing > 0}>
                    <span
                      class={css({
                        px: "1.5",
                        borderRadius: "badge",
                        bg: "status.warnSoft",
                        color: "status.warn",
                        textStyle: "badge",
                        fontVariantNumeric: "tabular-nums",
                      })}
                      title={`${props.totalMissing} missing files`}
                    >
                      {props.totalMissing} missing
                    </span>
                  </Show>
                  <span
                    class={css({
                      textStyle: "meta",
                      color: "fg.muted",
                      fontVariantNumeric: "tabular-nums",
                    })}
                  >
                    {props.totalOnline}
                  </span>
                </span>
              </button>
            </section>

            <section class={css({ display: "flex", flexDirection: "column", gap: "1", minW: "0" })}>
              <div
                class={css({
                  px: "2",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "2",
                })}
              >
                <span
                  class={css({
                    textStyle: "badge",
                    letterSpacing: "kicker",
                    textTransform: "uppercase",
                    color: "fg.muted",
                  })}
                >
                  Folders
                </span>
                <button
                  type="button"
                  aria-label="Add photo folder"
                  title="Add photo folder"
                  disabled={!props.wailsConnected}
                  onClick={props.onAddRoot}
                  class={css({
                    w: "controlSm",
                    h: "controlSm",
                    borderRadius: "control",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "fg.secondary",
                    cursor: "pointer",
                    _canHover: { bg: "bg.fill", color: "fg.default" },
                    _disabled: { opacity: 0.42, cursor: "not-allowed", pointerEvents: "none" },
                  })}
                >
                  <FolderPlus size={14} />
                </button>
              </div>

              <Show
                when={props.roots.length > 0}
                fallback={
                  <p class={css({ px: "2", py: "1", textStyle: "meta", color: "fg.muted" })}>
                    No folders linked yet.
                  </p>
                }
              >
                <div
                  class={css({ display: "flex", flexDirection: "column", gap: "0.5", minW: "0" })}
                >
                  <For each={props.roots}>
                    {(root) => {
                      const isOffline = () => root.status === "offline";
                      const isActive = () => props.selectedRootId === root.id;
                      return (
                        <div
                          data-active={isActive() ? "true" : "false"}
                          class={css({
                            h: "row",
                            px: "2",
                            borderRadius: "control",
                            display: "flex",
                            alignItems: "center",
                            gap: "1.5",
                            minW: "0",
                            bg: "transparent",
                            transitionProperty: "background-color",
                            transitionDuration: "instant",
                            _canHover: {
                              bg: "bg.fill",
                            },
                            "&[data-active='true']": {
                              bg: "bg.raised",
                            },
                          })}
                        >
                          <button
                            type="button"
                            data-active={isActive() ? "true" : "false"}
                            data-offline={isOffline() ? "true" : "false"}
                            title={root.absPath}
                            onClick={() => {
                              props.onSelectRoot(root.id);
                              props.onClose();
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
                              textStyle: "control",
                              fontWeight: "normal",
                              color: "fg.secondary",
                              textAlign: "left",
                              "&[data-active='true']": {
                                fontWeight: "medium",
                                color: "fg.default",
                              },
                              "&[data-offline='true']": {
                                color: "fg.muted",
                              },
                            })}
                          >
                            <Show
                              when={isOffline()}
                              fallback={<Folder size={15} class={css({ flexShrink: 0 })} />}
                            >
                              <HardDrive size={15} class={css({ flexShrink: 0 })} />
                            </Show>
                            <span
                              class={css({
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                minW: "0",
                              })}
                            >
                              {middleTruncate(root.label || root.absPath, 18)}
                            </span>
                          </button>

                          <div
                            class={css({
                              display: "flex",
                              alignItems: "center",
                              gap: "1",
                              flexShrink: 0,
                            })}
                          >
                            <Show when={isOffline()}>
                              <span
                                class={css({
                                  px: "1",
                                  borderRadius: "badge",
                                  bg: "bg.fill",
                                  color: "fg.muted",
                                  textStyle: "badge",
                                })}
                              >
                                Offline
                              </span>
                            </Show>
                            <Show when={root.missingCount > 0}>
                              <span
                                class={css({
                                  px: "1",
                                  borderRadius: "badge",
                                  bg: "status.warnSoft",
                                  color: "status.warn",
                                  textStyle: "badge",
                                  fontVariantNumeric: "tabular-nums",
                                })}
                                title={`${root.missingCount} missing photos in this folder`}
                              >
                                {root.missingCount}
                              </span>
                            </Show>
                            <span
                              class={css({
                                textStyle: "meta",
                                color: "fg.muted",
                                fontVariantNumeric: "tabular-nums",
                              })}
                            >
                              {root.onlineCount}
                            </span>

                            <DropdownMenu.Root>
                              <DropdownMenu.Trigger
                                aria-label={`Actions for ${root.label}`}
                                class={css({
                                  w: "swatch",
                                  h: "swatch",
                                  borderRadius: "control",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  color: "fg.muted",
                                  cursor: "pointer",
                                  _canHover: { bg: "bg.fill", color: "fg.default" },
                                })}
                              >
                                <Ellipsis size={13} />
                              </DropdownMenu.Trigger>
                              <DropdownMenu.Portal>
                                <DropdownMenu.Content class={menuContentClass}>
                                  <DropdownMenu.Item
                                    class={menuActionItemClass}
                                    disabled={props.scanning}
                                    onSelect={() => props.onRescanRoot(root.id)}
                                  >
                                    <RefreshCw size={14} />
                                    Rescan Folder
                                  </DropdownMenu.Item>
                                  <DropdownMenu.Item
                                    class={menuActionItemClass}
                                    onSelect={() => props.onRelocateRoot(root.id)}
                                  >
                                    <HardDrive size={14} />
                                    Relocate Folder…
                                  </DropdownMenu.Item>
                                  <DropdownMenu.Separator
                                    class={css({ h: "0", my: "1", borderTop: "hairline" })}
                                  />
                                  <DropdownMenu.Item
                                    class={menuDangerClass}
                                    onSelect={() => setConfirmRoot(root)}
                                  >
                                    <Trash2 size={14} />
                                    Remove Folder…
                                  </DropdownMenu.Item>
                                </DropdownMenu.Content>
                              </DropdownMenu.Portal>
                            </DropdownMenu.Root>
                          </div>
                        </div>
                      );
                    }}
                  </For>
                </div>
              </Show>
            </section>
          </div>

          <div
            data-sidebar-footer="true"
            class={css({
              flexShrink: 0,
              px: "3",
              py: "2",
              borderTop: "hairline",
            })}
          >
            <DropdownMenu.Root placement="top-start" gutter={6} sameWidth>
              <DropdownMenu.Trigger
                disabled={!props.wailsConnected}
                title={props.activeLibrary.dir || props.activeLibrary.name}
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
                  transitionProperty: "background-color, border-color",
                  transitionDuration: "press",
                  transitionTimingFunction: "out",
                  _canHover: {
                    bg: "bg.fill",
                  },
                  "&[data-expanded]": {
                    bg: "bg.fill",
                    borderColor: "border.hairline",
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
                  <Database size={14} class={css({ color: "fg.secondary", flexShrink: 0 })} />
                  <span
                    class={css({
                      textStyle: "control",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    })}
                  >
                    {middleTruncate(props.activeLibrary.name || "Folio", 20)}
                  </span>
                </span>
                <ChevronsUpDown size={13} class={css({ color: "fg.muted", flexShrink: 0 })} />
              </DropdownMenu.Trigger>

              <DropdownMenu.Portal>
                <DropdownMenu.Content class={menuContentClass}>
                  <DropdownMenu.Group>
                    <DropdownMenu.GroupLabel
                      class={css({ px: "2", py: "1", textStyle: "badge", color: "fg.muted" })}
                    >
                      Libraries
                    </DropdownMenu.GroupLabel>
                    <For each={props.libraries}>
                      {(lib) => (
                        <DropdownMenu.Item
                          class={menuItemClass}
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

                  <DropdownMenu.Item
                    class={menuActionItemClass}
                    onSelect={props.onOpenCreateLibrary}
                  >
                    <Plus size={14} />
                    New Library…
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    class={menuActionItemClass}
                    onSelect={props.onOpenLibraryDialog}
                  >
                    <FolderOpen size={14} />
                    Open Library Folder…
                  </DropdownMenu.Item>

                  <DropdownMenu.Separator class={css({ h: "0", my: "1", borderTop: "hairline" })} />

                  <DropdownMenu.Item class={menuActionItemClass} onSelect={props.onPurgeCache}>
                    <Trash2 size={14} />
                    Purge Thumbnail Cache
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </aside>
      </Show>

      <AlertDialog.Root
        open={confirmRoot() !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen && !removing()) {
            setConfirmRoot(null);
          }
        }}
      >
        <AlertDialog.Portal>
          <AlertDialog.Overlay
            class={css({
              position: "fixed",
              inset: "0",
              bg: "bg.scrim",
              zIndex: "modal",
            })}
          />
          <div
            class={css({
              position: "fixed",
              inset: "0",
              zIndex: "modal",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              p: "4",
            })}
          >
            <AlertDialog.Content
              class={css({
                w: "full",
                maxW: "modalSm",
                bg: "bg.float",
                border: "floatTop",
                borderRadius: "modal",
                boxShadow: "float",
                p: "6",
                display: "flex",
                flexDirection: "column",
                gap: "4",
              })}
            >
              <AlertDialog.Title class={css({ textStyle: "title", color: "fg.default" })}>
                Remove Folder from Library?
              </AlertDialog.Title>
              <AlertDialog.Description class={css({ textStyle: "body", color: "fg.secondary" })}>
                Removing “{confirmRoot()?.label}” deletes its catalog records, ratings, tags, and
                collection entries from Folio. Your original files on disk remain untouched.
              </AlertDialog.Description>
              <p
                class={css({
                  px: "3",
                  py: "2",
                  borderRadius: "control",
                  bg: "bg.surface",
                  border: "hairline",
                  textStyle: "mono",
                  color: "fg.muted",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                })}
                title={confirmRoot()?.absPath}
              >
                {confirmRoot()?.absPath}
              </p>

              <div class={css({ display: "flex", justifyContent: "flex-end", gap: "2" })}>
                <AlertDialog.CloseButton
                  class={button({ variant: "secondary", size: "md" })}
                  disabled={removing()}
                >
                  Cancel
                </AlertDialog.CloseButton>
                <button
                  type="button"
                  class={button({ variant: "danger", size: "md" })}
                  disabled={removing()}
                  onClick={() => void handleConfirmRemove()}
                >
                  Remove from Library
                </button>
              </div>
            </AlertDialog.Content>
          </div>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </>
  );
}
