import { describe, expect, it } from "vite-plus/test";
import {
  getDensityShortcutDelta,
  isBadgeToggleShortcut,
  isSidebarToggleShortcut,
} from "./shortcuts";

function makeKeyEvent(
  key: string,
  opts: Partial<{
    metaKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    target: HTMLElement | null;
  }> = {},
): KeyboardEvent {
  const ev = new KeyboardEvent("keydown", {
    key,
    metaKey: Boolean(opts.metaKey),
    ctrlKey: Boolean(opts.ctrlKey),
    altKey: Boolean(opts.altKey),
    shiftKey: Boolean(opts.shiftKey),
  });
  if (opts.target !== undefined) {
    Object.defineProperty(ev, "target", { value: opts.target });
  }
  return ev;
}

describe("global shortcuts", () => {
  it("matches Cmd+\\ and Ctrl+\\ sidebar shortcuts and ignores editable targets", () => {
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const editable = document.createElement("div");
    editable.contentEditable = "true";

    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { metaKey: true }))).toBe(true);
    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { ctrlKey: true }))).toBe(true);
    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { metaKey: true, shiftKey: true }))).toBe(
      false,
    );
    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { metaKey: true, altKey: true }))).toBe(
      false,
    );
    expect(isSidebarToggleShortcut(makeKeyEvent("\\"))).toBe(false);
    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { metaKey: true, target: input }))).toBe(
      false,
    );
    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { ctrlKey: true, target: textarea }))).toBe(
      false,
    );
    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { metaKey: true, target: editable }))).toBe(
      false,
    );
  });

  it("matches plain J badge shortcut and ignores modifiers or editable targets", () => {
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");

    expect(isBadgeToggleShortcut(makeKeyEvent("j"))).toBe(true);
    expect(isBadgeToggleShortcut(makeKeyEvent("J"))).toBe(true);
    expect(isBadgeToggleShortcut(makeKeyEvent("j", { metaKey: true }))).toBe(false);
    expect(isBadgeToggleShortcut(makeKeyEvent("j", { ctrlKey: true }))).toBe(false);
    expect(isBadgeToggleShortcut(makeKeyEvent("j", { altKey: true }))).toBe(false);
    expect(isBadgeToggleShortcut(makeKeyEvent("j", { target: input }))).toBe(false);
    expect(isBadgeToggleShortcut(makeKeyEvent("J", { target: textarea }))).toBe(false);
  });

  it("matches [ and ] density shortcuts and ignores modifiers or editable targets", () => {
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");

    expect(getDensityShortcutDelta(makeKeyEvent("["))).toBe(-20);
    expect(getDensityShortcutDelta(makeKeyEvent("]"))).toBe(20);
    expect(getDensityShortcutDelta(makeKeyEvent("p"))).toBe(0);
    expect(getDensityShortcutDelta(makeKeyEvent("[", { metaKey: true }))).toBe(0);
    expect(getDensityShortcutDelta(makeKeyEvent("]", { ctrlKey: true }))).toBe(0);
    expect(getDensityShortcutDelta(makeKeyEvent("[", { altKey: true }))).toBe(0);
    expect(getDensityShortcutDelta(makeKeyEvent("[", { target: input }))).toBe(0);
    expect(getDensityShortcutDelta(makeKeyEvent("]", { target: textarea }))).toBe(0);
  });
});
