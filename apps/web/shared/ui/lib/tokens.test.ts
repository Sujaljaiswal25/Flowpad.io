import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { contrastRatio } from "@repo/common";
import { describe, expect, it } from "vitest";

// Contrast and palette rules for the colour tokens (docs/UI-PLAN.md 4.1). Reads the real
// tokens.css, so a token edit that breaks a rule fails here.

const css = readFileSync(
  fileURLToPath(new URL("../../styles/tokens.css", import.meta.url)),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

type Tokens = Record<string, string>;

function block(selector: RegExp): Tokens {
  const match = selector.exec(css);
  if (!match?.[1]) throw new Error(`No block for ${selector}`);
  const tokens: Tokens = {};
  for (const [, name, value] of match[1].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
    tokens[name!] = value!.trim();
  }
  return tokens;
}

const THEMES: Record<string, Tokens> = {
  light: block(/:root,\s*\[data-theme="light"\]\s*\{([^}]*)\}/),
  dark: block(/\[data-theme="dark"\]\s*\{([^}]*)\}/),
};

function hex(tokens: Tokens, name: string): string {
  const value = tokens[name];
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw new Error(`--${name} must be a 6-digit hex colour, got ${value}`);
  }
  return value;
}

/** Hue in degrees (0..360) and HSL saturation (0..1). */
function hueAndSaturation(color: string): { hue: number; saturation: number } {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return { hue: 0, saturation: 0 };
  const saturation = d / (1 - Math.abs(2 * l - 1));
  let hue: number;
  if (max === r) hue = ((g - b) / d) % 6;
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  return { hue: (hue * 60 + 360) % 360, saturation };
}

const PAIRS: [fg: string, bg: string, min: number][] = [
  ["text", "bg-surface", 4.5],
  ["text", "bg-subtle", 4.5],
  ["text-muted", "bg-surface", 4.5],
  ["text-muted", "bg-subtle", 4.5],
  ["text-faint", "bg-surface", 4.5],
  ["text-faint", "bg-subtle", 4.5],
  ["accent-text", "accent", 4.5],
  ["danger", "bg-surface", 4.5],
  ["success", "bg-surface", 4.5],
  ["warning", "bg-surface", 4.5],
  ["border-input", "bg-surface", 3],
  ["focus-ring", "bg-surface", 3],
  ["focus-ring", "bg-app", 3],
  // Status tints (U1.3): message text is --text; --danger only for borders and icons.
  ["text", "danger-subtle", 4.5],
  ["text", "success-subtle", 4.5],
  ["text", "warning-subtle", 4.5],
  // Selected states and the OWNER badge.
  ["accent", "accent-subtle", 4.5],
  // Text on filled danger buttons (and their hover).
  ["bg-surface", "danger", 4.5],
  ["bg-surface", "danger-hover", 4.5],
];

const ACCENT_TOKENS = ["accent", "accent-hover", "accent-subtle", "focus-ring"];
const PURPLE_HUES = { from: 235, to: 335 };
const GRAY_SATURATION = 0.15;

describe.each(Object.keys(THEMES))("%s theme tokens", (theme) => {
  const tokens = THEMES[theme]!;

  it.each(PAIRS)("--%s on --%s has contrast >= %s", (fg, bg, min) => {
    expect(contrastRatio(hex(tokens, fg), hex(tokens, bg))).toBeGreaterThanOrEqual(min);
  });

  it.each(ACCENT_TOKENS)("--%s is not a purple-family colour", (name) => {
    const { hue, saturation } = hueAndSaturation(hex(tokens, name));
    const purple =
      saturation >= GRAY_SATURATION && hue >= PURPLE_HUES.from && hue <= PURPLE_HUES.to;
    expect(purple, `--${name} hue ${hue.toFixed(0)}°`).toBe(false);
  });
});

// Content that is always drawn light (exports, thumbnails) sits on "paper" that never
// follows the theme: the same light values in both theme blocks.
const PAPER_TOKENS = ["paper", "paper-alt", "paper-border"];

describe("paper tokens", () => {
  it.each(PAPER_TOKENS)("--%s is the same light value in both themes", (name) => {
    const light = hex(THEMES.light!, name);
    expect(hex(THEMES.dark!, name)).toBe(light);
    expect(contrastRatio(light, "#000000")).toBeGreaterThan(10);
  });
});

describe("--backdrop", () => {
  it.each(Object.keys(THEMES))("is a translucent black in the %s theme", (theme) => {
    expect(THEMES[theme]!.backdrop).toMatch(/^rgba\(0, 0, 0, 0?\.\d+\)$/);
  });
});
