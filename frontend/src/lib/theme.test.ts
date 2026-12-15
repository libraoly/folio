import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { triggerThemeTransition } from "./theme";

describe("triggerThemeTransition", () => {
  afterEach(() => {
    vi.useRealTimers();
    delete document.documentElement.dataset.themeTransitioning;
  });

  it("sets and clears data-theme-transitioning during manual theme toggles", () => {
    vi.useFakeTimers();
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as typeof window.matchMedia;

    try {
      delete document.documentElement.dataset.themeTransitioning;
      triggerThemeTransition();
      expect(document.documentElement.dataset.themeTransitioning).toBe("true");

      vi.advanceTimersByTime(199);
      expect(document.documentElement.dataset.themeTransitioning).toBe("true");

      vi.advanceTimersByTime(1);
      expect(document.documentElement.dataset.themeTransitioning).toBeUndefined();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});
