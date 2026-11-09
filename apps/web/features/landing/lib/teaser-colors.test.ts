import { PRESENCE_COLORS } from "@repo/common";
import { describe, expect, it } from "vitest";
import { TEASER_CURSOR_COLORS } from "./teaser-colors";

/** HSL hue in degrees of a #rrggbb color. */
function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  if (delta === 0) return 0;
  const h =
    max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return (h * 60 + 360) % 360;
}

describe("TEASER_CURSOR_COLORS", () => {
  it("are three distinct presence palette colors", () => {
    expect(TEASER_CURSOR_COLORS).toHaveLength(3);
    expect(new Set(TEASER_CURSOR_COLORS).size).toBe(3);
    for (const color of TEASER_CURSOR_COLORS) expect(PRESENCE_COLORS).toContain(color);
  });

  it("stay outside the purple family (hue 235 to 335 degrees)", () => {
    for (const color of TEASER_CURSOR_COLORS) {
      const h = hue(color);
      expect(h < 235 || h > 335, `${color} has hue ${h.toFixed(0)}`).toBe(true);
    }
  });
});
