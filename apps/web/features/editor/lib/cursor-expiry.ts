import { CURSOR_COORD_LIMIT, type Point } from "@repo/common";
import type { RemoteCursor, RemoteCursors } from "@/shared/sync/sync-adapter";

/** A cursor with no update for this long fades out. */
export const CURSOR_STALE_MS = 10_000;
/** The fade; the cursor is removed once it has run. */
export const CURSOR_FADE_MS = 300;

/**
 * Marks cursors silent for CURSOR_STALE_MS as stale and removes those silent past the fade.
 * Returns the same map when nothing changes, so a sweep re-renders nothing.
 */
export function sweepCursors(cursors: RemoteCursors, now: number): RemoteCursors {
  let next: Map<string, RemoteCursor> | null = null;
  for (const [userId, cursor] of cursors) {
    const silent = now - cursor.lastSeen;
    if (silent >= CURSOR_STALE_MS + CURSOR_FADE_MS) {
      next ??= new Map(cursors);
      next.delete(userId);
    } else if (silent >= CURSOR_STALE_MS && !cursor.stale) {
      next ??= new Map(cursors);
      next.set(userId, { ...cursor, stale: true });
    }
  }
  return next ?? cursors;
}

const clamp = (value: number) =>
  Number.isFinite(value) ? Math.min(CURSOR_COORD_LIMIT, Math.max(-CURSOR_COORD_LIMIT, value)) : 0;

/** Before drawing: the server drops far points, but a client never trusts that. */
export function clampCursorPoint({ x, y }: Point): Point {
  return { x: clamp(x), y: clamp(y) };
}
