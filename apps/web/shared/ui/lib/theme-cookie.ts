// Theme preference (UI-PLAN U1.1, rule U4): stored ONLY in the plain cookie "theme", never
// localStorage. Not httpOnly: the inline head script and the client read it.

export const THEMES = ["light", "system", "dark"] as const;
export type Theme = (typeof THEMES)[number];
export type ResolvedTheme = "light" | "dark";

export const THEME_COOKIE = "theme";
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

function isTheme(value: string): value is Theme {
  return (THEMES as readonly string[]).includes(value);
}

/**
 * The preference from a cookie header (document.cookie format, "a=1; theme=dark").
 * Anything missing or invalid is "system". The first "theme" pair wins, as in the
 * inline script. Values are compared as is (no decoding, case-sensitive).
 */
export function parseThemeCookie(cookieHeader: string | undefined): Theme {
  for (const part of (cookieHeader ?? "").split(";")) {
    const pair = part.trim();
    if (!pair.startsWith(`${THEME_COOKIE}=`)) continue;
    const value = pair.slice(THEME_COOKIE.length + 1).trim();
    return isTheme(value) ? value : "system";
  }
  return "system";
}

/** The document.cookie string for a preference. `secure` adds Secure (https pages). */
export function serializeThemeCookie(theme: Theme, { secure }: { secure: boolean }): string {
  const cookie = `${THEME_COOKIE}=${theme}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax`;
  return secure ? `${cookie}; Secure` : cookie;
}

export function resolveTheme(preference: Theme, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === "system") return systemPrefersDark ? "dark" : "light";
  return preference;
}

/** Order of the icon toggle: light -> system -> dark -> light (same as the segmented control). */
export function nextTheme(theme: Theme): Theme {
  return THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length] ?? "system";
}

export const THEME_LABELS: Record<Theme, string> = {
  light: "Light",
  system: "System",
  dark: "Dark",
};

export const DARK_QUERY = "(prefers-color-scheme: dark)";

/**
 * Inline <head> script (app/layout.tsx): sets data-theme on <html> before the first paint,
 * so a dark preference never flashes light. Same rules as parseThemeCookie and
 * resolveTheme (theme-cookie.test.ts runs both on the same cases). Static text, so pages
 * stay static. If a Content-Security-Policy is added (Phase 6), allow it by its sha256
 * hash (it never changes per request) or a nonce. Errors leave data-theme unset: the CSS
 * falls back to light.
 */
export const THEME_INIT_SCRIPT =
  "(function(){try{" +
  `var m=document.cookie.match(/(?:^|;)\\s*${THEME_COOKIE}=([^;]*)/);` +
  'var p=m?m[1].trim():"system";' +
  'if(p!=="light"&&p!=="dark")p="system";' +
  `var d=p==="dark"||(p==="system"&&!!window.matchMedia&&window.matchMedia(${JSON.stringify(DARK_QUERY)}).matches);` +
  'document.documentElement.setAttribute("data-theme",d?"dark":"light")' +
  "}catch(e){}})()";
