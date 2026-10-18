// A stable color per user for presence (cursors, avatars). TODO(phase 4): shared with the
// client once presence broadcasts exist.

const COLORS = [
  "#e8590c",
  "#1971c2",
  "#2f9e44",
  "#9c36b5",
  "#c2255c",
  "#0c8599",
  "#f08c00",
  "#5f3dc4",
];

export function userColor(userId: string): string {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length] ?? COLORS[0]!;
}
