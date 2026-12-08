import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PRESENCE_COLORS, contrastRatio, readableTextColor } from "@repo/common";
import { describe, expect, it } from "vitest";
import { EXPORT_BACKGROUND, JPEG_MATTE, getCanvasTheme } from "./theme";

// Canvas chrome colours (UI-PLAN 4.3): visible on both canvas backgrounds, teal (never
// purple), and the canvas background and grid dot agree with tokens.css.

const css = readFileSync(
  fileURLToPath(new URL("./styles/tokens.css", import.meta.url)),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

function tokens(selector: RegExp): Record<string, string> {
  const block = selector.exec(css)?.[1] ?? "";
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [
      name,
      value!.trim(),
    ]),
  );
}
const TOKENS = {
  light: tokens(/:root,\s*\[data-theme="light"\]\s*\{([^}]*)\}/),
  dark: tokens(/\[data-theme="dark"\]\s*\{([^}]*)\}/),
};

function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

describe.each(["light", "dark"] as const)("getCanvasTheme(%s)", (theme) => {
  const colors = getCanvasTheme(theme);

  it("matches --bg-canvas and --canvas-grid-dot in tokens.css", () => {
    expect(colors.canvasBackground).toBe(TOKENS[theme]["bg-canvas"]);
    expect(colors.gridDot).toBe(TOKENS[theme]["canvas-grid-dot"]);
  });

  it("keeps selection, handles, binding highlight and cursor outline visible (>= 3:1)", () => {
    for (const color of [colors.selection, colors.bindingHighlight, colors.anchorStroke]) {
      expect(contrastRatio(color, colors.canvasBackground)).toBeGreaterThanOrEqual(3);
    }
    expect(contrastRatio(colors.handleStroke, colors.handleFill)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(colors.anchorStroke, colors.anchorFill)).toBeGreaterThanOrEqual(3);
  });

  it("uses the teal accent family for selection (no purple: hue outside 235..335)", () => {
    for (const color of [colors.selection, colors.bindingHighlight, colors.handleStroke]) {
      const h = hue(color);
      expect(h < 235 || h > 335, `${color} hue ${h}`).toBe(true);
      expect(h).toBeGreaterThan(150);
      expect(h).toBeLessThan(200);
    }
  });

  it("keeps the laser pointer trail visible on the canvas (>= 3:1)", () => {
    expect(contrastRatio(colors.laser, colors.canvasBackground)).toBeGreaterThanOrEqual(3);
  });

  it("puts the arrow label on the canvas background", () => {
    expect(colors.arrowLabelBackground).toBe(colors.canvasBackground);
  });
});

describe("export and data constants", () => {
  it("export always uses the LIGHT canvas background; the JPEG matte is white", () => {
    expect(EXPORT_BACKGROUND).toBe(getCanvasTheme("light").canvasBackground);
    expect(EXPORT_BACKGROUND).toBe("#ffffff");
    expect(JPEG_MATTE).toBe("#ffffff");
  });
});

// Remote cursor labels (U9): the name is drawn in readableTextColor on a tag filled with the
// presence colour, so the text must read on the tag in either theme.
describe("remote cursor labels", () => {
  it.each(PRESENCE_COLORS)("label text on %s has contrast >= 4.5", (color) => {
    expect(contrastRatio(readableTextColor(color), color)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(PRESENCE_COLORS)("cursor %s is visible on the light canvas (>= 3:1)", (color) => {
    expect(contrastRatio(color, getCanvasTheme("light").canvasBackground)).toBeGreaterThanOrEqual(
      3,
    );
  });
});
