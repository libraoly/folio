import * as AlertDialog from "@kobalte/core/alert-dialog";
import * as DropdownMenu from "@kobalte/core/dropdown-menu";
import { Ellipsis, Folder, FolderPlus, HardDrive, Images, RefreshCw, Trash2 } from "@lucide/solid";
import { createSignal, For, Show } from "solid-js";
import { css } from "styled-system/css";
import { button, navRow } from "styled-system/recipes";
import type { RootDTO } from "../api/folio";
import { middleTruncate } from "../grid/justifiedLayout";

interface SidebarProps {
  open: boolean;
  roots: readonly RootDTO[];
  totalOnline: number;
  totalMissing: number;
  selectedRootId: number;
  wailsConnected: boolean;
  scanning: boolean;
  onClose: () => void;
  onSelectRoot: (rootID: number) => void;
  onAddRoot: () => void;
  onRescanRoot: (rootID: number) => void;
  onRelocateRoot: (rootID: number) => void;
  onRemoveRoot: (rootID: number) => Promise<void>;
}

const menuContentClass = css({
  minW: "menuMin",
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
      <Show when={props.open}>
        <div
          onClick={props.onClose}
          class={css({
            display: { base: "none", _compactSidebar: "block" },
            position: "fixed",
            inset: "0",
            bg: "bg.scrim",
            zIndex: "drawer",
          })}
        />
      </Show>

      <aside
        aria-label="Library Navigation"
        data-open={props.open ? "true" : "false"}
        class={css({
          w: "sidebar",
          flexShrink: 0,
          bg: "bg.surface",
          borderRight: "hairline",
          p: "3",
          display: {
            base: "flex",
            _compactSidebar: "none",
          },
          flexDirection: "column",
          gap: "4",
          overflowY: "auto",
          userSelect: "none",
          _compactSidebar: {
            "&[data-open='true']": {
              display: "flex",
              position: "fixed",
              top: "topbar",
              bottom: "0",
              left: "0",
              zIndex: "drawer",
              boxShadow: "float",
            },
          },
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
                class={css({ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" })}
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
            <div class={css({ display: "flex", flexDirection: "column", gap: "0.5", minW: "0" })}>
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
                                class={menuItemClass}
                                disabled={props.scanning}
                                onSelect={() => props.onRescanRoot(root.id)}
                              >
                                <RefreshCw size={14} />
                                Rescan Folder
                              </DropdownMenu.Item>
                              <DropdownMenu.Item
                                class={menuItemClass}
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
      </aside>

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
