import { colorForUser, PRESENCE_COLORS } from "@repo/common";
import type { Collaborators } from "../sync/sync-adapter";

export type { Collaborators };

/** Avatars in the header; the rest collapse into "+N". */
export const MAX_AVATARS = 5;

export interface PresenceEntry {
  userId: string;
  /** The display name (the session's name for the current user). */
  name: string;
  /** What the avatar is called: "You", the name, or "Unnamed". */
  label: string;
  initials: string;
  color: string;
  isSelf: boolean;
}

export interface PresenceView {
  shown: PresenceEntry[];
  hidden: PresenceEntry[];
  /** For the group: "3 people here: Asha, Ben, You". */
  label: string;
}

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

/** The first user-perceived character: a whole emoji or a letter with its marks. */
function firstGrapheme(word: string): string {
  if (segmenter) {
    for (const { segment } of segmenter.segment(word)) return segment;
    return "";
  }
  // Without Intl.Segmenter: at least never split a surrogate pair.
  return Array.from(word)[0] ?? "";
}

/** Up to two characters (first and last word), uppercased; "?" for a blank name. */
export function initials(name: string): string {
  const words = name.split(/\s+/u).filter(Boolean);
  const first = words[0];
  if (first === undefined) return "?";
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  return (firstGrapheme(first) + (last ? firstGrapheme(last) : "")).toLocaleUpperCase();
}

const PALETTE: ReadonlySet<string> = new Set(PRESENCE_COLORS);

/** Only palette colors reach the style attribute; anything else gets the user's own. */
const safeColor = (userId: string, color: string) =>
  PALETTE.has(color) ? color : colorForUser(userId);

const displayName = (name: string) => (name.trim() ? name.trim() : "Unnamed");

/**
 * The header's presence list: the current user first (always, from the session, even
 * before room_state or while offline), then the others in join order, capped at
 * `max` avatars.
 */
export function presenceView(
  collaborators: Collaborators,
  self: { id: string; name: string },
  max: number = MAX_AVATARS,
): PresenceView {
  const me: PresenceEntry = {
    userId: self.id,
    name: self.name,
    label: "You",
    initials: initials(self.name),
    color: colorForUser(self.id),
    isSelf: true,
  };
  const others: PresenceEntry[] = [];
  for (const [userId, { name, color }] of collaborators) {
    if (userId === self.id) continue;
    others.push({
      userId,
      name,
      label: displayName(name),
      initials: initials(name),
      color: safeColor(userId, color),
      isSelf: false,
    });
  }
  const all = [me, ...others];
  const shown = all.slice(0, max);
  const hidden = all.slice(max);
  const count = all.length;
  // Others first, "You" last, reads naturally: "Asha, Ben, You".
  const names = [...shown.slice(1).map((entry) => entry.label), me.label].join(", ");
  const more = hidden.length > 0 ? ` and ${hidden.length} more` : "";
  const label = `${count} ${count === 1 ? "person" : "people"} here: ${names}${more}`;
  return { shown, hidden, label };
}
