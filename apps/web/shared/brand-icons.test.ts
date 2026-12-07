import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { contrastRatio } from "@repo/common";
import { describe, expect, it } from "vitest";
import { BRAND_ICON_COLORS, THEME_COLORS, brandIconSvg } from "./brand-icons";

// The icon and theme-color constants are the only colours outside tokens.css (browsers
// cannot read CSS variables there). They must equal the tokens and follow the palette rule.

const css = readFileSync(
  fileURLToPath(new URL("./styles/tokens.css", import.meta.url)),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = (selector: RegExp) => {
  const body = selector.exec(css)?.[1] ?? "";
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map(([, n, v]) => [n, v!.trim()]),
  ) as Record<string, string>;
};
const TOKENS = {
  light: tokens(/:root,\s*\[data-theme="light"\]\s*\{([^}]*)\}/),
  dark: tokens(/\[data-theme="dark"\]\s*\{([^}]*)\}/),
};

/** Hue (degrees) and HSL saturation of a #rrggbb colour. */
function hueAndSaturation(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return { hue: 0, saturation: 0 };
  const l = (max + min) / 2;
  const saturation = d / (1 - Math.abs(2 * l - 1));
  const raw = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { hue: (raw * 60 + 360) % 360, saturation };
}

describe.each(["light", "dark"] as const)("%s brand icon and theme colour", (theme) => {
  const colors = BRAND_ICON_COLORS[theme];
  const t = TOKENS[theme];

  it("match tokens.css (tile = --accent, mark = --accent-text, theme-color = --bg-app)", () => {
    expect(colors.tile).toBe(t["accent"]);
    expect(colors.mark).toBe(t["accent-text"]);
    expect(THEME_COLORS[theme]).toBe(t["bg-app"]);
  });

  it("the mark is readable on the tile", () => {
    expect(contrastRatio(colors.mark, colors.tile)).toBeGreaterThanOrEqual(4.5);
  });

  it("are not purple-family colours", () => {
    for (const color of [colors.tile, colors.mark, THEME_COLORS[theme]]) {
      const { hue, saturation } = hueAndSaturation(color);
      expect(saturation >= 0.15 && hue >= 235 && hue <= 335, `${color} hue ${hue}`).toBe(false);
    }
  });

  it("draw the logo mark as a plain SVG with only these colours", () => {
    const svg = brandIconSvg(theme);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain(colors.tile);
    expect(svg).toContain(colors.mark);
    expect(svg).not.toMatch(/<script|on\w+=|href/i);
    const colorsUsed = svg.match(/#[0-9a-f]{3,8}\b/gi) ?? [];
    expect(new Set(colorsUsed)).toEqual(new Set([colors.tile, colors.mark]));
  });
});
