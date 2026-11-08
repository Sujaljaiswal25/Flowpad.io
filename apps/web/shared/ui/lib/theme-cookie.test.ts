import { describe, expect, it } from "vitest";
import {
  nextTheme,
  parseThemeCookie,
  resolveTheme,
  serializeThemeCookie,
  THEME_INIT_SCRIPT,
  THEMES,
  type Theme,
} from "./theme-cookie";

// Cookie headers (document.cookie format) and the preference each one must give.
const CASES: [string | undefined, Theme][] = [
  [undefined, "system"],
  ["", "system"],
  ["theme=light", "light"],
  ["theme=dark", "dark"],
  ["theme=system", "system"],
  ["a=1; theme=dark; b=2", "dark"],
  ["a=1;theme=light", "light"],
  ["theme=Dark", "system"],
  ["theme=dark ", "dark"],
  ["theme=", "system"],
  ["theme=purple", "system"],
  ["theme=darkness", "system"],
  ["mytheme=dark", "system"],
  ["xtheme=dark; theme=light", "light"],
  ["theme=dark; theme=light", "dark"],
  ["theme", "system"],
  ["theme=%64ark", "system"],
];

describe("parseThemeCookie", () => {
  it.each(CASES)("%j -> %s", (header, expected) => {
    expect(parseThemeCookie(header)).toBe(expected);
  });
});

describe("serializeThemeCookie", () => {
  it("writes name, path, max-age of one year and SameSite=Lax, never HttpOnly", () => {
    const cookie = serializeThemeCookie("dark", { secure: false });
    expect(cookie).toBe("theme=dark; Path=/; Max-Age=31536000; SameSite=Lax");
    expect(cookie.toLowerCase()).not.toContain("httponly");
  });

  it("adds Secure only when asked", () => {
    expect(serializeThemeCookie("light", { secure: true })).toBe(
      "theme=light; Path=/; Max-Age=31536000; SameSite=Lax; Secure",
    );
  });

  it("round-trips through parseThemeCookie", () => {
    for (const theme of THEMES) {
      const pair = serializeThemeCookie(theme, { secure: true }).split(";")[0];
      expect(parseThemeCookie(pair)).toBe(theme);
    }
  });
});

describe("resolveTheme", () => {
  it("keeps an explicit choice and follows the system otherwise", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });
});

describe("nextTheme", () => {
  it("cycles light -> system -> dark -> light", () => {
    expect(nextTheme("light")).toBe("system");
    expect(nextTheme("system")).toBe("dark");
    expect(nextTheme("dark")).toBe("light");
  });
});

/** Runs the inline script against a fake document and window; returns data-theme. */
function runInitScript(
  cookie: string,
  options: { systemDark?: boolean; matchMedia?: boolean; throwOnCookie?: boolean } = {},
): string | undefined {
  const attributes: Record<string, string> = {};
  const documentElement = {
    setAttribute: (name: string, value: string) => {
      attributes[name] = value;
    },
  };
  const fakeDocument = {
    documentElement,
    get cookie(): string {
      if (options.throwOnCookie) throw new Error("SecurityError");
      return cookie;
    },
  };
  const queries: string[] = [];
  const fakeWindow =
    options.matchMedia === false
      ? {}
      : {
          matchMedia: (query: string) => {
            queries.push(query);
            return { matches: query === "(prefers-color-scheme: dark)" && !!options.systemDark };
          },
        };
  // The script is a static string from our own module; run it with the fakes in scope.
  new Function("document", "window", THEME_INIT_SCRIPT)(fakeDocument, fakeWindow);
  return attributes["data-theme"];
}

describe("THEME_INIT_SCRIPT", () => {
  it.each(CASES)("agrees with parseThemeCookie for %j", (header, expected) => {
    for (const systemDark of [false, true]) {
      expect(runInitScript(header ?? "", { systemDark })).toBe(resolveTheme(expected, systemDark));
    }
  });

  it("falls back to light when matchMedia is missing", () => {
    expect(runInitScript("theme=system", { matchMedia: false })).toBe("light");
    expect(runInitScript("theme=dark", { matchMedia: false })).toBe("dark");
  });

  it("never throws (cookies blocked): leaves data-theme unset, CSS falls back to light", () => {
    expect(() => runInitScript("", { throwOnCookie: true })).not.toThrow();
    expect(runInitScript("", { throwOnCookie: true })).toBeUndefined();
  });

  it("is a small static IIFE", () => {
    expect(THEME_INIT_SCRIPT.startsWith("(function(){")).toBe(true);
    expect(THEME_INIT_SCRIPT.length).toBeLessThan(600);
  });
});
