export type AppearanceMode = "dark" | "light";

let themeTransitionTimer: ReturnType<typeof setTimeout> | undefined;

export function triggerThemeTransition(): void {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return;
  }
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  const root = document.documentElement;
  root.dataset.themeTransitioning = "true";
  if (themeTransitionTimer !== undefined) {
    clearTimeout(themeTransitionTimer);
  }
  themeTransitionTimer = setTimeout(() => {
    themeTransitionTimer = undefined;
    delete root.dataset.themeTransitioning;
  }, 200);
}
