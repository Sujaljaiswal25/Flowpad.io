import { validStylePatch } from "@repo/common";

// Custom colours in the style panel: a hex input (stricter than applyStyle, which only needs
// a non-empty string) and the "is this swatch checked" comparison.

export type ColorField = "strokeColor" | "fillColor";

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/;

/** "#ABC" -> "#aabbcc", "#1971C2" -> "#1971c2"; null for anything else. */
function normalizeHex(input: string): string | null {
  const value = input.trim().toLowerCase();
  if (!HEX.test(value)) return null;
  if (value.length === 7) return value;
  return `#${[...value.slice(1)].map((digit) => digit + digit).join("")}`;
}

/**
 * The colour to store for a typed hex value (#rgb or #rrggbb, normalized to lowercase
 * #rrggbb), or null when it is not hex or applyStyle would refuse it.
 */
export function parseCustomColor(input: string, field: ColorField): string | null {
  const hex = normalizeHex(input);
  if (hex === null) return null;
  return validStylePatch({ [field]: hex })[field] ?? null;
}

/**
 * Whether a stored colour is this option: trimmed and case-insensitive, #abc equals #aabbcc,
 * transparent equals only transparent. Mixed (or no value) checks nothing.
 */
export function isColorChecked(stored: unknown, option: string): boolean {
  if (typeof stored !== "string") return false;
  const a = stored.trim().toLowerCase();
  const b = option.trim().toLowerCase();
  if (a === "transparent" || b === "transparent") return a === b;
  const hexA = normalizeHex(a);
  const hexB = normalizeHex(b);
  if (hexA !== null || hexB !== null) return hexA === hexB;
  return a === b;
}
