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
