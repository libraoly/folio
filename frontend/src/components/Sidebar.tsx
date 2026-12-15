import * as AlertDialog from "@kobalte/core/alert-dialog";
import * as ContextMenu from "@kobalte/core/context-menu";
import * as DropdownMenu from "@kobalte/core/dropdown-menu";
import {
  Check,
  ChevronsUpDown,
  Ellipsis,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Images,
  LoaderCircle,
  PanelLeft,
  Plus,
  RefreshCw,
  Trash2,
} from "@lucide/solid";
import { createSignal, For, Show } from "solid-js";
import { css, cx } from "styled-system/css";
import { button, dialog, drawer, menu, navRow } from "styled-system/recipes";
import type { LibraryDTO, RootDTO } from "../api/folio";
import { middleTruncate } from "../grid/justifiedLayout";
import { FolioMark } from "./FolioMark";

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
  busy?: boolean;
  addingRoot?: boolean;
  onClose: () => void;
  onToggleCollapse: () => void;
  onSwitchLibrary: (dir: string) => void;
  onOpenCreateLibrary: () => void;
  onOpenLibraryDialog: () => void;
  onPurgeCache: () => void;
  onSelectRoot: (rootID: number) => void;
  onAddRoot: () => void;
  onRescanRoot: (rootID: number) => void;
  onPrewarmRoot: (rootID: number) => void;
  onRelocateRoot: (rootID: number) => void;
  onRemoveRoot: (rootID: number) => Promise<void>;
}

export function Sidebar(props: SidebarProps) {
  const [confirmRoot, setConfirmRoot] = createSignal<RootDTO | null>(null);
  const [removing, setRemoving] = createSignal(false);
  const menuStyles = menu();
  const dangerMenuItemClass = menu({ tone: "danger" }).item;
  const dialogStyles = dialog();
  const drawerStyles = drawer();

  const isVisible = () => (props.isCompact ? props.open : !props.collapsed);

  const activeConfirmRoot = () => {
    const current = confirmRoot();
    if (!current) {
      return null;
    }
    return props.roots.find((r) => r.id === current.id) ?? current;
  };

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

  const renderRootMenuItems = (root: () => RootDTO) => (
    <>
      <DropdownMenu.Item
        class={menuStyles.item}
        disabled={root().scanning}
        onSelect={() => props.onRescanRoot(root().id)}
      >
        <RefreshCw size={14} />
        Rescan Folder
      </DropdownMenu.Item>
      <DropdownMenu.Item
        class={menuStyles.item}
        disabled={root().status === "offline" || root().scanning || root().prewarming}
        onSelect={() => props.onPrewarmRoot(root().id)}
      >
        <Images size={14} />
        Pre-generate Thumbnails
      </DropdownMenu.Item>
      <DropdownMenu.Item class={menuStyles.item} onSelect={() => props.onRelocateRoot(root().id)}>
        <HardDrive size={14} />
        Relocate Folder…
      </DropdownMenu.Item>
      <DropdownMenu.Separator class={menuStyles.separator} />
      <DropdownMenu.Item class={dangerMenuItemClass} onSelect={() => setConfirmRoot(root())}>
        <Trash2 size={14} />
        Remove Folder…
      </DropdownMenu.Item>
    </>
  );

  return (
    <>
      <Show when={props.isCompact}>
        <div
          aria-hidden={!props.open ? "true" : undefined}
          data-open={props.open ? "true" : "false"}
          onClick={props.onClose}
          class={drawerStyles.backdrop}
        />
      </Show>

      <div
        data-open={isVisible() ? "true" : "false"}
        data-compact={props.isCompact ? "true" : "false"}
        class={drawerStyles.shell}
      >
        <aside
          aria-label="Library Navigation"
          aria-hidden={!isVisible() ? "true" : undefined}
          inert={!isVisible()}
          data-open={isVisible() ? "true" : "false"}
          data-window-focused={props.windowFocused ? "true" : "false"}
          data-compact={props.isCompact ? "true" : "false"}
          class={drawerStyles.panel}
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
                <span
                  class={css({
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "1.5",
                    pl: "1",
                    textStyle: "control",
                    fontWeight: "semibold",
                    letterSpacing: "title",
                    color: "fg.default",
                  })}
                >
                  <FolioMark size={14} />
                  <span>Folio</span>
                </span>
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
              class={button({ variant: "ghost", size: "iconSm" })}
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
              <div
                class={css({
                  h: "swatch",
                  pl: "2",
                  pr: "0",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                })}
              >
                <span
                  class={css({
                    textStyle: "meta",
                    fontWeight: "medium",
                    color: "fg.muted",
                  })}
                >
                  Catalog
                </span>
              </div>

              <button
                type="button"
                class={navRow()}
                data-active={props.selectedRootId === 0 ? "true" : "false"}
                aria-current={props.selectedRootId === 0 ? "page" : undefined}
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
                      textStyle: "mono",
                      color: "fg.muted",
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
                <button
                  type="button"
                  aria-label="Add photo folder"
                  aria-busy={props.addingRoot ? "true" : undefined}
                  title={props.addingRoot ? "Opening folder picker…" : "Add photo folder"}
                  disabled={
                    !props.wailsConnected || Boolean(props.busy) || Boolean(props.addingRoot)
                  }
                  onClick={props.onAddRoot}
                  class={button({ variant: "ghost", size: "iconXs" })}
                >
                  <Show when={props.addingRoot} fallback={<FolderPlus size={14} />}>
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
                  <For each={props.roots} keyed={(root) => root.id}>
                    {(root) => {
                      const [menuOpen, setMenuOpen] = createSignal(false);
                      const isOffline = () => root().status === "offline";
                      const isActive = () => props.selectedRootId === root().id;
                      return (
                        <ContextMenu.Root>
                          <ContextMenu.Trigger
                            data-folder-row="true"
                            data-active={isActive() ? "true" : "false"}
                            data-menu-open={menuOpen() ? "true" : "false"}
                            class={cx(
                              navRow({ tone: isOffline() ? "offline" : "default" }),
                              css({ gap: "1.5" }),
                            )}
                          >
                            <button
                              type="button"
                              data-active={isActive() ? "true" : "false"}
                              aria-current={isActive() ? "page" : undefined}
                              data-offline={isOffline() ? "true" : "false"}
                              title={root().absPath}
                              onClick={() => {
                                props.onSelectRoot(root().id);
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
                              <Show when={root().missingCount > 0}>
                                <span
                                  class={css({
                                    px: "1",
                                    borderRadius: "badge",
                                    bg: "status.warnSoft",
                                    color: "status.warn",
                                    textStyle: "badge",
                                    fontVariantNumeric: "tabular-nums",
                                  })}
                                  title={`${root().missingCount} missing photos in this folder`}
                                >
                                  {root().missingCount}
                                </span>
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
                                  <DropdownMenu.Root open={menuOpen()} onOpenChange={setMenuOpen}>
                                    <DropdownMenu.Trigger
                                      aria-label={`Actions for ${root().label}`}
                                      class={button({ variant: "ghost", size: "iconXs" })}
                                    >
                                      <Ellipsis size={13} />
                                    </DropdownMenu.Trigger>
                                    <DropdownMenu.Portal>
                                      <DropdownMenu.Content class={menuStyles.content}>
                                        {renderRootMenuItems(root)}
                                      </DropdownMenu.Content>
                                    </DropdownMenu.Portal>
                                  </DropdownMenu.Root>
                                </span>
                              </div>
                            </div>
                          </ContextMenu.Trigger>

                          <ContextMenu.Portal>
                            <ContextMenu.Content class={menuStyles.content}>
                              {renderRootMenuItems(root)}
                            </ContextMenu.Content>
                          </ContextMenu.Portal>
                        </ContextMenu.Root>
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
                    {middleTruncate(props.activeLibrary.name || "Folio", 20)}
                  </span>
                </span>
                <ChevronsUpDown size={13} class={css({ color: "fg.muted", flexShrink: 0 })} />
              </DropdownMenu.Trigger>

              <DropdownMenu.Portal>
                <DropdownMenu.Content class={menuStyles.content}>
                  <DropdownMenu.Group>
                    <DropdownMenu.GroupLabel class={menuStyles.groupLabel}>
                      Libraries
                    </DropdownMenu.GroupLabel>
                    <For each={props.libraries} keyed={(lib) => lib.dir}>
                      {(lib) => (
                        <DropdownMenu.Item
                          class={menuStyles.item}
                          onSelect={() => {
                            if (!lib().active) {
                              props.onSwitchLibrary(lib().dir);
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
                        </DropdownMenu.Item>
                      )}
                    </For>
                  </DropdownMenu.Group>

                  <DropdownMenu.Separator class={menuStyles.separator} />

                  <DropdownMenu.Item class={menuStyles.item} onSelect={props.onOpenCreateLibrary}>
                    <Plus size={14} />
                    New Library…
                  </DropdownMenu.Item>
                  <DropdownMenu.Item class={menuStyles.item} onSelect={props.onOpenLibraryDialog}>
                    <FolderOpen size={14} />
                    Open Library Folder…
                  </DropdownMenu.Item>

                  <DropdownMenu.Separator class={menuStyles.separator} />

                  <DropdownMenu.Item class={dangerMenuItemClass} onSelect={props.onPurgeCache}>
                    <Trash2 size={14} />
                    Purge Thumbnail Cache
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </aside>
      </div>

      <AlertDialog.Root
        open={confirmRoot() !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen && !removing()) {
            setConfirmRoot(null);
          }
        }}
      >
        <AlertDialog.Portal>
          <AlertDialog.Overlay class={dialogStyles.backdrop} />
          <div class={dialogStyles.positioner}>
            <AlertDialog.Content class={dialogStyles.content}>
              <AlertDialog.Title class={dialogStyles.title}>
                Remove Folder from Library?
              </AlertDialog.Title>
              <AlertDialog.Description class={dialogStyles.description}>
                <Show when={activeConfirmRoot()?.scanning || activeConfirmRoot()?.prewarming}>
                  {"Active indexing for this folder will be canceled. "}
                </Show>
                Removing “{activeConfirmRoot()?.label}” deletes its catalog records, ratings, tags,
                and collection entries from Folio. Your original files on disk remain untouched.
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
                title={activeConfirmRoot()?.absPath}
              >
                {activeConfirmRoot()?.absPath}
              </p>

              <div class={dialogStyles.footer}>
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
