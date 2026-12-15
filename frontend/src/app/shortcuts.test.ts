import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { WorkspaceStore } from "@/stores";
import { attachGlobalShortcuts } from "./shortcuts";

const isMacPlatform =
  typeof navigator === "object" && /Mac|iPod|iPhone|iPad/.test(navigator.platform);

function makeWorkspaceStub() {
  const toggleSidebar = vi.fn();
  const stepDensity = vi.fn();
  const toggleBadges = vi.fn();

  const workspace = {
    toggleSidebar,
    stepDensity,
    toggleBadges,
  } as unknown as WorkspaceStore;

  return { workspace, toggleSidebar, stepDensity, toggleBadges };
}

function dispatchKey(
  target: EventTarget,
  opts: {
    key: string;
    code: string;
    metaKey?: boolean;
    ctrlKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
    repeat?: boolean;
    isComposing?: boolean;
    cancelable?: boolean;
  },
): KeyboardEvent {
  const ev = new KeyboardEvent("keydown", {
    key: opts.key,
    code: opts.code,
    metaKey: Boolean(opts.metaKey),
    ctrlKey: Boolean(opts.ctrlKey),
    altKey: Boolean(opts.altKey),
    shiftKey: Boolean(opts.shiftKey),
    repeat: Boolean(opts.repeat),
    isComposing: Boolean(opts.isComposing),
    bubbles: true,
    cancelable: opts.cancelable ?? true,
  });
  target.dispatchEvent(ev);
  return ev;
}

describe("attachGlobalShortcuts", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
    document.body.innerHTML = "";
  });

  it("handles $mod+Backslash across English and Chinese IME while rejecting extras, repeats, and editables", () => {
    const { workspace, toggleSidebar } = makeWorkspaceStub();
    cleanups.push(attachGlobalShortcuts(workspace));

    const modOpts = isMacPlatform ? { metaKey: true } : { ctrlKey: true };
    const wrongModOpts = isMacPlatform ? { ctrlKey: true } : { metaKey: true };

    const ev1 = dispatchKey(window, { key: "\\", code: "Backslash", ...modOpts });
    expect(ev1.defaultPrevented).toBe(true);
    expect(toggleSidebar).toHaveBeenCalledTimes(1);

    dispatchKey(window, { key: "、", code: "Backslash", ...modOpts });
    expect(toggleSidebar).toHaveBeenCalledTimes(2);

    dispatchKey(window, { key: "\\", code: "Backslash" });
    dispatchKey(window, { key: "\\", code: "Backslash", ...wrongModOpts });
    dispatchKey(window, { key: "\\", code: "Backslash", ...modOpts, shiftKey: true });
    dispatchKey(window, { key: "\\", code: "Backslash", ...modOpts, altKey: true });
    dispatchKey(window, { key: "\\", code: "Backslash", ...modOpts, repeat: true });
    expect(toggleSidebar).toHaveBeenCalledTimes(2);

    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const select = document.createElement("select");
    const editable = document.createElement("div");
    editable.contentEditable = "true";
    const editableChild = document.createElement("span");
    editable.appendChild(editableChild);
    document.body.append(input, textarea, select, editable);

    for (const el of [input, textarea, select, editable, editableChild]) {
      dispatchKey(el, { key: "\\", code: "Backslash", ...modOpts });
    }
    expect(toggleSidebar).toHaveBeenCalledTimes(2);
  });

  it("handles BracketLeft and BracketRight in English, Chinese IME, and repeat, while blocking Shift/modifiers/IME/modals", () => {
    const { workspace, stepDensity } = makeWorkspaceStub();
    cleanups.push(attachGlobalShortcuts(workspace));

    dispatchKey(window, { key: "[", code: "BracketLeft" });
    dispatchKey(window, { key: "【", code: "BracketLeft" });
    dispatchKey(window, { key: "【", code: "BracketLeft", repeat: true });
    dispatchKey(window, { key: "]", code: "BracketRight" });
    dispatchKey(window, { key: "】", code: "BracketRight" });
    dispatchKey(window, { key: "】", code: "BracketRight", repeat: true });

    expect(stepDensity.mock.calls).toEqual([[-1], [-1], [-1], [1], [1], [1]]);

    dispatchKey(window, { key: "{", code: "BracketLeft", shiftKey: true });
    dispatchKey(window, { key: "}", code: "BracketRight", shiftKey: true });
    dispatchKey(window, { key: "[", code: "BracketLeft", metaKey: true });
    dispatchKey(window, { key: "]", code: "BracketRight", ctrlKey: true });
    dispatchKey(window, { key: "[", code: "BracketLeft", altKey: true });
    dispatchKey(window, { key: "【", code: "BracketLeft", isComposing: true });
    expect(stepDensity).toHaveBeenCalledTimes(6);

    const preventListener = (e: KeyboardEvent) => e.preventDefault();
    window.addEventListener("keydown", preventListener, { capture: true });
    dispatchKey(window, { key: "[", code: "BracketLeft" });
    window.removeEventListener("keydown", preventListener, { capture: true });
    expect(stepDensity).toHaveBeenCalledTimes(6);

    const input = document.createElement("input");
    const select = document.createElement("select");
    document.body.append(input, select);
    dispatchKey(input, { key: "[", code: "BracketLeft" });
    dispatchKey(select, { key: "]", code: "BracketRight" });
    expect(stepDensity).toHaveBeenCalledTimes(6);

    for (const role of ["dialog", "alertdialog", "menu"]) {
      const overlay = document.createElement("div");
      overlay.setAttribute("role", role);
      document.body.appendChild(overlay);
      dispatchKey(window, { key: "[", code: "BracketLeft" });
      dispatchKey(window, { key: "]", code: "BracketRight" });
      overlay.remove();
    }
    expect(stepDensity).toHaveBeenCalledTimes(6);
  });

  it("handles KeyJ badge toggle and detaches cleanly on unsubscribe", () => {
    const { workspace, toggleBadges } = makeWorkspaceStub();
    const stop = attachGlobalShortcuts(workspace);

    dispatchKey(window, { key: "j", code: "KeyJ" });
    dispatchKey(window, { key: "J", code: "KeyJ" });
    expect(toggleBadges).toHaveBeenCalledTimes(2);

    dispatchKey(window, { key: "J", code: "KeyJ", shiftKey: true });
    dispatchKey(window, { key: "j", code: "KeyJ", metaKey: true });
    dispatchKey(window, { key: "j", code: "KeyJ", ctrlKey: true });
    dispatchKey(window, { key: "j", code: "KeyJ", altKey: true });
    dispatchKey(window, { key: "j", code: "KeyJ", repeat: true });

    const textarea = document.createElement("textarea");
    document.body.appendChild(textarea);
    dispatchKey(textarea, { key: "j", code: "KeyJ" });

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);
    dispatchKey(window, { key: "j", code: "KeyJ" });
    dialog.remove();

    expect(toggleBadges).toHaveBeenCalledTimes(2);

    stop();
    dispatchKey(window, { key: "j", code: "KeyJ" });
    expect(toggleBadges).toHaveBeenCalledTimes(2);
  });
});
