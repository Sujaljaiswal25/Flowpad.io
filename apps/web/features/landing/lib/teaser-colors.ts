import { PRESENCE_COLORS, type PresenceColor } from "@repo/common";

// Cursor colors of the landing page's collaboration teaser: real presence colors (rule 21),
// only ones outside the purple family (UI-PLAN 4.1; hues checked by the test).
// blue (216 degrees), green (131), orange (29).
export const TEASER_CURSOR_COLORS: readonly PresenceColor[] = [
  PRESENCE_COLORS[4],
  PRESENCE_COLORS[6],
  PRESENCE_COLORS[7],
];
