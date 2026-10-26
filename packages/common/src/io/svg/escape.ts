import { DEFAULT_FONT_STACK } from "../../elements/fonts.js";

// Untrusted-input safety for SVG export (CLAUDE.md export rule 8). Exported SVGs can be
// opened directly in a browser, where scripts run: every text node and attribute value is
// escaped, and colors and font families are reduced to a safe subset.

/**
 * Characters XML 1.0 forbids: C0 controls except tab, newline and carriage return; lone
 * surrogate halves (a valid pair, e.g. an emoji, is kept); U+FFFE and U+FFFF.
 */
const INVALID_XML =
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

/** Safe for both text content and attribute values. */
export function escapeXml(value: string): string {
  return value.replace(INVALID_XML, "").replace(/[&<>"']/g, (c) => ENTITIES[c] as string);
}

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const NUMBER = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)(?:%|deg)?`;
const FUNCTIONAL = new RegExp(
  String.raw`^(?:rgba?|hsla?)\(\s*${NUMBER}(?:\s*[,/]?\s*${NUMBER}){2,3}\s*\)$`,
  "i",
);
const NAMED = new Set([
  "transparent",
  "black",
  "white",
  "gray",
  "grey",
  "silver",
  "red",
  "maroon",
  "orange",
  "gold",
  "yellow",
  "olive",
  "lime",
  "green",
  "teal",
  "cyan",
  "blue",
  "navy",
  "indigo",
  "purple",
  "violet",
  "magenta",
  "pink",
  "brown",
]);

/**
 * The color when it is a hex color, rgb()/rgba()/hsl()/hsla() with plain numbers,
 * "transparent" or one of a short list of names; otherwise `fallback`.
 */
export function sanitizeColor(value: string, fallback: string): string {
  const color = value.trim();
  if (HEX.test(color) || FUNCTIONAL.test(color) || NAMED.has(color.toLowerCase())) return color;
  return fallback;
}

/**
 * A font stack reduced to letters, digits, spaces, commas, hyphens and underscores (quotes
 * removed: unquoted family names with spaces are valid CSS). Falls back to the default stack.
 */
export function sanitizeFontFamily(value: string): string {
  const families = value
    .replace(/[^A-Za-z0-9 ,_-]/g, "")
    .split(",")
    .map((family) => family.trim().replace(/\s+/g, " "))
    .filter((family) => family.length > 0);
  return families.length > 0 ? families.join(", ") : sanitizeFontFamily(DEFAULT_FONT_STACK);
}
