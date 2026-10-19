import { sanitizeDisplayName } from "@repo/common";
import { graphemes } from "./presence-view";

/** Characters (graphemes) shown in a cursor's name label before the ellipsis. */
export const MAX_CURSOR_LABEL = 24;

/** A remote cursor's label: sanitized, "Unnamed" if blank, cut on a grapheme boundary. */
export function cursorLabel(name: string): string {
  const clean = sanitizeDisplayName(name);
  if (!clean) return "Unnamed";
  const parts = graphemes(clean);
  return parts.length > MAX_CURSOR_LABEL ? `${parts.slice(0, MAX_CURSOR_LABEL).join("")}…` : clean;
}
