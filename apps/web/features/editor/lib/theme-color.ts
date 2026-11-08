import type { ResolvedTheme } from "@/shared/ui/lib/theme-cookie";

// Rule U2: element colours are data. A theme only maps them at draw time, here. Exports,
// SVG, thumbnails and JSON never call this (export/lib/svg.test.ts guards it).
//
// Dark = the CSS filter `invert(93%) hue-rotate(180deg)` (UI-PLAN D5) as plain sRGB maths:
// black strokes turn light, white turns into the dark canvas gray (#121212), and colours
// keep their hue. Alpha is never touched. Anything we cannot read is returned unchanged.

const INVERT_AMOUNT = 0.93;

/** CSS Filter Effects hue-rotate matrix for 180 degrees. */
const HUE_ROTATE = (() => {
  const cos = Math.cos(Math.PI);
  const sin = Math.sin(Math.PI);
  return [
    [
      0.213 + cos * 0.787 - sin * 0.213,
      0.715 - cos * 0.715 - sin * 0.715,
      0.072 - cos * 0.072 + sin * 0.928,
    ],
    [
      0.213 - cos * 0.213 + sin * 0.143,
      0.715 + cos * 0.285 + sin * 0.14,
      0.072 - cos * 0.072 - sin * 0.283,
    ],
    [
      0.213 - cos * 0.213 - sin * 0.787,
      0.715 - cos * 0.715 + sin * 0.715,
      0.072 + cos * 0.928 + sin * 0.072,
    ],
  ] as const;
})();

type Rgb = [number, number, number];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** 0..255 channels in, 0..255 channels out. */
function mapDark([r, g, b]: Rgb): Rgb {
  const inverted = [r, g, b].map((c) => {
    const unit = c / 255;
    return unit * (1 - INVERT_AMOUNT) + (1 - unit) * INVERT_AMOUNT;
  }) as Rgb;
  return HUE_ROTATE.map((row) =>
    Math.round(clamp01(row[0] * inverted[0] + row[1] * inverted[1] + row[2] * inverted[2]) * 255),
  ) as Rgb;
}

const hex2 = (value: number) => value.toString(16).padStart(2, "0");

function mapHex(color: string): string | null {
  const match = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color);
  if (!match) return null;
  let digits = match[1]!.toLowerCase();
  if (digits.length <= 4) digits = [...digits].map((d) => d + d).join("");
  const rgb = [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16)) as Rgb;
  const alpha = digits.slice(6);
  return `#${mapDark(rgb).map(hex2).join("")}${alpha}`;
}

const NUMBER = /^\d+(\.\d+)?$/;

function channel(text: string): number | null {
  if (!NUMBER.test(text)) return null;
  const value = Number(text);
  return value <= 255 ? value : null;
}

/** Alpha as a number 0..1 ("50%" becomes 0.5). */
function alphaValue(text: string): number | null {
  const percent = text.endsWith("%");
  const body = percent ? text.slice(0, -1) : text;
  if (!NUMBER.test(body)) return null;
  const value = percent ? Number(body) / 100 : Number(body);
  return value <= 1 ? value : null;
}

/** rgb() and rgba(), comma or space syntax ("rgb(1 2 3 / 50%)"). */
function mapRgb(color: string): string | null {
  const match = /^rgba?\(\s*([^()]*?)\s*\)$/i.exec(color);
  if (!match) return null;
  const body = match[1]!;
  let parts: string[];
  if (body.includes(",")) {
    parts = body.split(",").map((part) => part.trim());
  } else {
    const [channels = "", alpha, extra] = body.split("/").map((part) => part.trim());
    if (extra !== undefined) return null;
    parts = channels.split(/\s+/);
    if (alpha !== undefined) parts.push(alpha);
  }
  if (parts.length !== 3 && parts.length !== 4) return null;
  const rgb = parts.slice(0, 3).map(channel);
  if (rgb.some((value) => value === null)) return null;
  const mapped = mapDark(rgb as Rgb).join(", ");
  if (parts.length === 3) return `rgb(${mapped})`;
  const alpha = alphaValue(parts[3]!);
  return alpha === null ? null : `rgba(${mapped}, ${alpha})`;
}

const CACHE_LIMIT = 512;
const darkCache = new Map<string, string>();

/** The colour to draw for a stored element colour in the given theme. */
export function themeColor(color: string, theme: ResolvedTheme): string {
  if (theme === "light") return color;
  const cached = darkCache.get(color);
  if (cached !== undefined) return cached;
  const trimmed = color.trim();
  const mapped = (trimmed.startsWith("#") ? mapHex(trimmed) : mapRgb(trimmed)) ?? color;
  if (darkCache.size >= CACHE_LIMIT) darkCache.clear();
  darkCache.set(color, mapped);
  return mapped;
}
