import type { CanvasElement, Role } from "@repo/common";

/** The caller's role and display name, read from CanvasMember at join time. */
export type Membership = { role: Role; name: string };

export type SaveOutcome = "saved" | "missing";

/** Everything the WS server reads or writes in the database. Tests pass a fake. */
export interface RoomStore {
  /** The stored elements (not yet validated), or null if the canvas does not exist. */
  load(canvasId: string): Promise<unknown[] | null>;
  /** Writes the whole elements array and sets updatedAt to `at`. */
  save(canvasId: string, elements: CanvasElement[], at: Date): Promise<SaveOutcome>;
  /** Null when the user is not a member (also when the canvas does not exist). */
  getMembership(userId: string, canvasId: string): Promise<Membership | null>;
}
