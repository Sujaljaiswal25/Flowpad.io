"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ReactNode } from "react";
import {
  DARK_QUERY,
  parseThemeCookie,
  resolveTheme,
  serializeThemeCookie,
  type ResolvedTheme,
  type Theme,
} from "./lib/theme-cookie";
import { createThemeSwitching, type ThemeSwitching } from "./lib/theme-switching";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

interface ThemeContextValue {
  preference: Theme;
  resolved: ResolvedTheme;
  setPreference: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const readPreference = () => parseThemeCookie(document.cookie);
const serverPreference = (): Theme => "system";
const readSystemDark = () => window.matchMedia(DARK_QUERY).matches;
const serverSystemDark = () => false;

/** Same rule as THEME_INIT_SCRIPT: the cookie plus the OS setting decide data-theme. */
function applyDocumentTheme() {
  const resolved = resolveTheme(readPreference(), readSystemDark());
  document.documentElement.setAttribute("data-theme", resolved);
}

/**
 * <meta name="theme-color"> follows --bg-app of the theme currently applied. The layout has
 * one per system scheme (media); all of them get the applied colour, so a cookie preference
 * that differs from the system wins.
 */
function applyThemeColorMeta() {
  const color = getComputedStyle(document.documentElement).getPropertyValue("--bg-app").trim();
  if (!color) return;
  const metas = document.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (metas.length === 0) {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = color;
    document.head.appendChild(meta);
    return;
  }
  for (const meta of metas) meta.content = color;
}

/**
 * Theme preference (cookie "theme", rule U4) and the resolved light or dark theme. The
 * first paint is already right (THEME_INIT_SCRIPT in app/layout.tsx); on the server and
 * during hydration the preference reads "system", then the cookie value.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preferenceListeners] = useState(() => new Set<() => void>());
  const switching = useRef<ThemeSwitching | null>(null);

  const startSwitching = useCallback(() => {
    switching.current ??= createThemeSwitching(
      document.documentElement,
      () => window.matchMedia(REDUCED_MOTION_QUERY).matches,
    );
    switching.current.start();
  }, []);

  useEffect(
    () => () => {
      switching.current?.dispose();
      switching.current = null;
    },
    [],
  );

  const subscribePreference = useCallback(
    (onChange: () => void) => {
      preferenceListeners.add(onChange);
      return () => void preferenceListeners.delete(onChange);
    },
    [preferenceListeners],
  );
  const preference = useSyncExternalStore(subscribePreference, readPreference, serverPreference);

  // The OS setting matters only for "system"; the listener is removed otherwise and on unmount.
  const subscribeSystem = useCallback(
    (onChange: () => void) => {
      if (preference !== "system") return () => {};
      const query = window.matchMedia(DARK_QUERY);
      const listener = () => {
        startSwitching();
        applyDocumentTheme();
        onChange();
      };
      query.addEventListener("change", listener);
      return () => query.removeEventListener("change", listener);
    },
    [preference, startSwitching],
  );
  const systemDark = useSyncExternalStore(subscribeSystem, readSystemDark, serverSystemDark);
  const resolved = resolveTheme(preference, systemDark);

  const setPreference = useCallback(
    (theme: Theme) => {
      document.cookie = serializeThemeCookie(theme, { secure: location.protocol === "https:" });
      startSwitching();
      applyDocumentTheme();
      for (const listener of preferenceListeners) listener();
    },
    [preferenceListeners, startSwitching],
  );

  // First mount, preference change and OS change: data-theme is already applied here.
  useEffect(() => {
    applyThemeColorMeta();
  }, [resolved]);

  const value = useMemo(
    () => ({ preference, resolved, setPreference }),
    [preference, resolved, setPreference],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside ThemeProvider");
  return value;
}
