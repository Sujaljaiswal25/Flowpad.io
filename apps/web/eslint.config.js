import { nextJsConfig, nextPublicEnvSelector } from "@repo/config/eslint/next";

// Rule U1: UI colours come only from shared/styles/tokens.css (CSS variables) or from
// shared/theme.ts. Hex, rgb() and hsl() string literals are refused in UI code. Named
// colours ("white") are not caught here; the CSS ratchet test covers those in CSS.
const COLOR_PATTERN = String.raw`/#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(/i`;
const COLOR_MESSAGE =
  "No colour literals in UI code: use a CSS variable from shared/styles/tokens.css or a constant from shared/theme.ts.";
const colorSelectors = [
  { selector: `Literal[value=${COLOR_PATTERN}]`, message: COLOR_MESSAGE },
  { selector: `TemplateElement[value.raw=${COLOR_PATTERN}]`, message: COLOR_MESSAGE },
];

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...nextJsConfig,
  {
    files: ["app/**/*.{ts,tsx}", "features/**/components/**/*.{ts,tsx}", "shared/ui/**/*.{ts,tsx}"],
    // Allow-list: the token and theme files, the drawing palette, dev-only code, tests.
    ignores: [
      "shared/styles/**",
      "shared/theme.ts",
      "features/editor/lib/style-options.ts",
      "features/editor/lib/stress-scene.ts",
      "features/devtools/**",
      "**/*.test.{ts,tsx}",
    ],
    rules: {
      "no-restricted-syntax": ["error", nextPublicEnvSelector, ...colorSelectors],
    },
  },
  {
    // TEMPORARY (remove in U1.3): files that had colour literals when the guard was added.
    // They keep only the env rule; U1.3 moves their colours to getCanvasTheme.
    files: [
      "features/editor/components/EndpointHandles.tsx",
      "features/editor/components/SelectionTransformer.tsx",
    ],
    rules: {
      "no-restricted-syntax": ["error", nextPublicEnvSelector],
    },
  },
];
