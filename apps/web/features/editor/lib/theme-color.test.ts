import { describe, expect, it } from "vitest";
import { themeColor } from "./theme-color";

function rgbOf(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!match) throw new Error(`not a hex colour: ${hex}`);
  return [parseInt(match[1]!, 16), parseInt(match[2]!, 16), parseInt(match[3]!, 16)];
}

/** Hue in degrees (0..360) of an RGB colour, or null for grays. */
function hueOf([r, g, b]: [number, number, number]): number | null {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 1) return null;
  const d = max - min;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

describe("themeColor (light)", () => {
  it("is the identity for every input", () => {
    for (const color of ["#1e1e1e", "#abc", "rgba(1, 2, 3, 0.5)", "transparent", "red", "nope"]) {
      expect(themeColor(color, "light")).toBe(color);
    }
  });
});

describe("themeColor (dark): invert(93%) then hue-rotate(180deg)", () => {
  it("turns the default black stroke into a light neutral gray", () => {
    const [r, g, b] = rgbOf(themeColor("#1e1e1e", "dark"));
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(1);
    expect(r).toBeGreaterThanOrEqual(0xc8);
    expect(r).toBeLessThanOrEqual(0xe8);
  });

  it("turns white into the dark canvas gray #121212 and black into a light gray", () => {
    expect(themeColor("#ffffff", "dark")).toBe("#121212");
    expect(themeColor("#fff", "dark")).toBe("#121212");
    const [r] = rgbOf(themeColor("#000000", "dark"));
    expect(r).toBeGreaterThan(0xe8);
  });

  it("keeps the hue of saturated colours (red stays red-ish)", () => {
    for (const [input, hue] of [
      ["#ff0000", 0],
      ["#e03131", 0],
      ["#2f9e44", 130],
      ["#1971c2", 210],
    ] as const) {
      const mapped = hueOf(rgbOf(themeColor(input, "dark")));
      expect(mapped, input).not.toBeNull();
      expect(hueDistance(mapped!, hue), input).toBeLessThan(25);
    }
  });

  it("keeps transparent and alpha unchanged", () => {
    expect(themeColor("transparent", "dark")).toBe("transparent");
    expect(themeColor("#ffffff80", "dark")).toBe("#12121280");
    expect(themeColor("#fff8", "dark")).toBe("#12121288");
    expect(themeColor("rgba(255, 255, 255, 0.5)", "dark")).toBe("rgba(18, 18, 18, 0.5)");
    expect(themeColor("rgb(255 255 255 / 25%)", "dark")).toBe("rgba(18, 18, 18, 0.25)");
  });

  it("maps rgb() like the matching hex", () => {
    expect(themeColor("rgb(30, 30, 30)", "dark")).toBe(
      `rgb(${rgbOf(themeColor("#1e1e1e", "dark")).join(", ")})`,
    );
  });

  it("returns unknown or invalid input unchanged", () => {
    for (const color of [
      "red",
      "white",
      "",
      "#12",
      "#12345",
      "#gggggg",
      "rgb(1, 2)",
      "rgb(300, 0, 0)",
      "hsl(0, 100%, 50%)",
      "rgba(1, 2, 3, 4, 5)",
      "url(#x)",
    ]) {
      expect(themeColor(color, "dark")).toBe(color);
    }
  });

  it("is case-insensitive for hex and gives the same result twice (cache)", () => {
    expect(themeColor("#E03131", "dark")).toBe(themeColor("#e03131", "dark"));
    expect(themeColor("#e03131", "dark")).toBe(themeColor("#e03131", "dark"));
  });

  it("is not expected to be its own inverse", () => {
    const twice = themeColor(themeColor("#1e1e1e", "dark"), "dark");
    expect(twice).not.toBe("#1e1e1e");
  });
});
