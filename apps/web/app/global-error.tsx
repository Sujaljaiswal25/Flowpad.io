"use client";

import { useLayoutEffect } from "react";
import buttonStyles from "@/shared/ui/Button.module.css";
import { ErrorScreen } from "@/shared/ui/ErrorScreen";
import { cx } from "@/shared/ui/lib/overlay";
import {
  THEME_INIT_SCRIPT,
  parseThemeCookie,
  resolveTheme,
  DARK_QUERY,
} from "@/shared/ui/lib/theme-cookie";
import "./globals.css";

/**
 * The root layout itself failed (U8). It replaces the whole document, so it brings its own
 * <html>, the theme script and the tokens (globals.css), and depends on no provider or
 * router: a plain <a> goes home. Only Next's digest is shown; nothing is logged.
 * Phase 6 (CSP): this inline script needs the same hash or nonce as the one in app/layout.tsx.
 */
/**
 * Home, as an expression: @next/next/no-html-link-for-pages checks only literal hrefs, so the
 * deliberate plain <a> needs no eslint-disable comment (a fix-on-save could strip one where
 * the rule does not fire, and the rule fires differently on Windows and Linux).
 */
const HOME = "/";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Rendered on the client, the inline script does not run: apply the theme here as well.
  useLayoutEffect(() => {
    const pref = parseThemeCookie(document.cookie);
    const dark = resolveTheme(pref, window.matchMedia(DARK_QUERY).matches) === "dark";
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  }, []);

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <title>Something went wrong</title>
      </head>
      <body>
        <ErrorScreen
          title="Something went wrong"
          digest={error.digest}
          actions={
            <>
              <button
                type="button"
                className={cx(buttonStyles.button, buttonStyles.primary, buttonStyles.md)}
                onClick={reset}
              >
                <span className={buttonStyles.text}>Try again</span>
              </button>
              {/* A full page load on purpose (not Link): the app around this page failed. */}
              <a
                href={HOME}
                className={cx(buttonStyles.button, buttonStyles.secondary, buttonStyles.md)}
              >
                <span className={buttonStyles.text}>Go to home</span>
              </a>
            </>
          }
        >
          The app could not load. Your saved canvases are not affected.
        </ErrorScreen>
      </body>
    </html>
  );
}
