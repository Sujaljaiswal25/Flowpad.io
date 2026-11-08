// While data-theme-switching is on <html>, globals.css transitions background and text
// colours only (--duration-theme). It is set only on a theme CHANGE (never on load) and
// never with prefers-reduced-motion.

export const THEME_SWITCHING_ATTRIBUTE = "data-theme-switching";
/** Keep equal to --duration-theme in tokens.css. */
export const THEME_SWITCH_MS = 150;

interface AttributeTarget {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

export interface ThemeSwitching {
  /** Call right before data-theme changes. */
  start(): void;
  /** Clears the timer and the attribute (unmount). */
  dispose(): void;
}

export function createThemeSwitching(
  root: AttributeTarget,
  prefersReducedMotion: () => boolean,
): ThemeSwitching {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    root.removeAttribute(THEME_SWITCHING_ATTRIBUTE);
  };

  return {
    start() {
      if (prefersReducedMotion()) {
        stop();
        return;
      }
      if (timer !== undefined) clearTimeout(timer);
      root.setAttribute(THEME_SWITCHING_ATTRIBUTE, "");
      timer = setTimeout(stop, THEME_SWITCH_MS);
    },
    dispose: stop,
  };
}
