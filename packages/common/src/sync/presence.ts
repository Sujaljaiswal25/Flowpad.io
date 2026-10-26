// Presence colors (LLD 6.4): one stable color per user, the same on the server (room_state,
// user_joined) and the client (the current user before room_state arrives).

/**
 * Every color carries white initials at 4.5:1 or more, and any two are at least 20 apart
 * in CIE76 (presence.test.ts checks both). Changing the order or the hash recolors users.
 */
export const PRESENCE_COLORS = [
  "#b91c1c", // red
  "#c2255c", // pink
  "#862e9c", // grape
  "#5f3dc4", // violet
  "#1c5fc4", // blue
  "#0b7285", // cyan
  "#2b7a3a", // green
  "#b85a00", // orange
  "#7a6200", // olive
  "#495057", // gray
] as const;

export type PresenceColor = (typeof PRESENCE_COLORS)[number];

/** FNV-1a over the UTF-16 code units: stable across sessions and processes. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function colorForUser(userId: string): PresenceColor {
  return PRESENCE_COLORS[hash(userId) % PRESENCE_COLORS.length] ?? PRESENCE_COLORS[0];
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function channels(hex: string): [number, number, number] {
  const digits = hex.slice(1);
  const full = digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as [number, number, number];
}

/** WCAG 2 relative luminance of a #rgb or #rrggbb color. */
function luminance(hex: string): number {
  const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = channels(hex).map(linear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio (1 to 21) of two hex colors. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const LIGHT_TEXT = "#ffffff";
const DARK_TEXT = "#1e1e1e";

/** White or near-black, whichever reads better on `background`; dark for a non-hex value. */
export function readableTextColor(background: string): string {
  if (!HEX.test(background)) return DARK_TEXT;
  return contrastRatio(LIGHT_TEXT, background) >= contrastRatio(DARK_TEXT, background)
    ? LIGHT_TEXT
    : DARK_TEXT;
}

// C0 and C1 controls, DEL, the bidi marks (ALM, LRM, RLM) and the bidi embeddings, overrides
// and isolates that could reorder the text drawn around a name. ZWJ (U+200D) stays: emoji
// sequences need it.
const UNSAFE_IN_NAMES =
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

/** A name as it may be drawn: no control characters or bidi overrides, trimmed. */
export function sanitizeDisplayName(name: string): string {
  return name.replace(UNSAFE_IN_NAMES, "").trim();
}
