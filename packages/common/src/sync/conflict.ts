import type { CanvasElement } from "../elements/element.js";
import { shouldAccept } from "./merge.js";

// Conflict handling (task 4.6, PRD COL-6, CLAUDE.md rule 18). Pure: the editor store keeps the
// state (held-back copies per active id, the last local version per id) and calls these.

/** What a remote copy does to the scene while some elements are in a local gesture. */
export type RemoteAction = "apply" | "ignore" | "hold" | "deleteWins";

/**
 * - `ignore`: the stored copy beats it (merge rule, LLD 3.2).
 * - `apply`: not in a gesture, stored as given.
 * - `hold`: in a gesture: held back until the release, which bumps above it.
 * - `deleteWins`: a winning tombstone for an element in a gesture: applied at once, and the
 *   gesture lets go of the element (a remote deletion wins over a local gesture).
 */
export function classifyRemote(
  stored: CanvasElement | undefined,
  incoming: CanvasElement,
  active: boolean,
): RemoteAction {
  if (!shouldAccept(stored, incoming)) return "ignore";
  if (!active) return "apply";
  return incoming.isDeleted ? "deleteWins" : "hold";
}

/** The held-back copy to keep for one element: the merge rule's winner. */
export function keepHeld(held: CanvasElement | undefined, incoming: CanvasElement): CanvasElement {
  return held && !shouldAccept(held, incoming) ? held : incoming;
}

/**
 * What a local commit bumps from: the stored copy, or the held-back remote copy if its version
 * is higher, so the commit lands above everything this client has seen.
 */
export function bumpBase(
  stored: CanvasElement | undefined,
  held: CanvasElement | undefined,
): CanvasElement | undefined {
  if (!stored) return held;
  return held && held.version > stored.version ? held : stored;
}

/** The copy of an element this user's last local commit produced. */
export interface LocalVersion {
  version: number;
  versionNonce: number;
  isDeleted: boolean;
}

export const localVersionOf = (element: CanvasElement): LocalVersion => ({
  version: element.version,
  versionNonce: element.versionNonce,
  isDeleted: element.isDeleted,
});

/**
 * Undo and redo skip an element someone else changed since this user's last local commit of
 * it (LLD 8.9). Exception: both copies are tombstones (I deleted it and a concurrent tombstone
 * won the tie-break): still mine to undo.
 */
export function changedBySomeoneElse(
  current: CanvasElement | undefined,
  last: LocalVersion | undefined,
): boolean {
  if (!current) return false;
  if (!last) return true;
  if (current.version === last.version && current.versionNonce === last.versionNonce) return false;
  return !(current.isDeleted && last.isDeleted);
}
