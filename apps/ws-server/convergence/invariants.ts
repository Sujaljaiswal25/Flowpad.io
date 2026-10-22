import {
  getAnchorPoint,
  linearPointsInScene,
  shouldAccept,
  type CanvasElement,
  type Role,
} from "@repo/common";
import type { CommitRecord, VersionDrop } from "./sim-client.js";

// The convergence invariants, as pure functions over what a run recorded. Each failure
// carries the invariant, a label and the CLAUDE.md / LLD rule it breaks.

export interface Failure {
  invariant: string;
  label: string;
  rule: string;
  client?: number;
  detail: unknown;
}

/** The fields that must match everywhere (LLD 3.1); anything else is local state. */
export function canonical(element: CanvasElement): string {
  const e = element as CanvasElement & Record<string, unknown>;
  return JSON.stringify([
    e.id,
    e.type,
    e.x,
    e.y,
    e.width,
    e.height,
    e.angle,
    e["points"] ?? null,
    e.strokeColor,
    e.fillColor,
    e.strokeWidth,
    e.strokeStyle,
    e.opacity,
    e.roundness,
    e.zIndex,
    e.groupIds,
    e["text"] ?? null,
    e["fontSize"] ?? null,
    e["startBinding"] ?? null,
    e["endBinding"] ?? null,
    e.isDeleted,
    e.version,
    e.versionNonce,
  ]);
}

export function canonicalScene(scene: ReadonlyMap<string, CanvasElement>): Map<string, string> {
  return new Map([...scene.keys()].sort().map((id) => [id, canonical(scene.get(id)!)]));
}

/** The ids where two scenes differ (missing on one side, or a different canonical form). */
export function sceneDiff(
  a: ReadonlyMap<string, CanvasElement>,
  b: ReadonlyMap<string, CanvasElement>,
): string[] {
  const ca = canonicalScene(a);
  const cb = canonicalScene(b);
  const ids = new Set([...ca.keys(), ...cb.keys()]);
  return [...ids].filter((id) => ca.get(id) !== cb.get(id)).sort();
}

export const describeElement = (element: CanvasElement | undefined) =>
  element
    ? `${element.type} v${element.version}/${element.versionNonce}${element.isDeleted ? " deleted" : ""}`
    : "missing";

// ---- 3. no deleted element came back ----

export interface Tombstone {
  id: string;
  version: number;
  versionNonce: number;
  /** The client that committed it, if known. */
  author: number | null;
}

export interface RevivalStats {
  ownUndo: number;
  concurrentEdit: number;
}

/**
 * A live element whose id has a tombstone below its version came back. Legit: an undo or
 * redo by the client that deleted it (LLD 8.9); a concurrent edit that never saw the delete
 * (LLD 3.2: the higher version wins) is counted, not failed. Failures: an edit or undo from a
 * client that HAD the tombstone (LLD 8.9), and a gesture that held the deletion back
 * (CLAUDE.md rule 18: a remote deletion wins over a local gesture).
 */
export function checkRevivals(
  scene: ReadonlyMap<string, CanvasElement>,
  tombstones: readonly Tombstone[],
  commitsByCopy: ReadonlyMap<string, { client: number; record: CommitRecord }>,
): { failures: Failure[]; stats: RevivalStats } {
  const failures: Failure[] = [];
  const stats: RevivalStats = { ownUndo: 0, concurrentEdit: 0 };
  const byId = new Map<string, Tombstone[]>();
  for (const tomb of tombstones) {
    const list = byId.get(tomb.id) ?? [];
    list.push(tomb);
    byId.set(tomb.id, list);
  }
  for (const element of scene.values()) {
    if (element.isDeleted) continue;
    const beaten = (byId.get(element.id) ?? []).filter((t) => shouldAccept(t as never, element));
    if (beaten.length === 0) continue;
    const latest = beaten.reduce((a, b) => (a.version >= b.version ? a : b));
    const found = commitsByCopy.get(copyKey(element));
    const detail = {
      id: element.id,
      final: describeElement(element),
      tombstone: `v${latest.version} by client ${latest.author ?? "?"}`,
      revivedBy: found ? `client ${found.client} (${found.record.cause})` : "unknown",
      wasActive: found?.record.wasActive,
      heldTombstone: found?.record.heldTombstone,
    };
    if (!found) {
      failures.push({
        invariant: "3-no-revival",
        label: "REVIVED_BY_UNKNOWN",
        rule: "LLD 3.2 / 6.6 (every winning copy comes from a client commit)",
        detail,
      });
      continue;
    }
    const { client, record } = found;
    const undoLike = record.cause === "undo" || record.cause === "redo";
    if (record.prevDeleted === true) {
      // Undoing its OWN delete (also when a concurrent twin tombstone won the tie-break).
      if (undoLike && beaten.some((t) => t.author === client)) {
        stats.ownUndo++;
        continue;
      }
      failures.push({
        invariant: "3-no-revival",
        label: undoLike ? "UNDO_REVIVED_OTHERS_DELETE" : "EDIT_REVIVED_SEEN_DELETE",
        rule: "LLD 8.9 (undo and redo never bring back an element deleted by someone else)",
        client,
        detail,
      });
      continue;
    }
    if (record.wasActive && record.heldTombstone) {
      failures.push({
        invariant: "3-no-revival",
        label: "KNOWN-RULE18: REMOTE_DELETE_LOST_TO_GESTURE",
        rule: "CLAUDE.md rule 18 (a remote deletion wins over a local gesture)",
        client,
        detail,
      });
      continue;
    }
    stats.concurrentEdit++;
  }
  return { failures, stats };
}

export const copyKey = (e: { id: string; version: number; versionNonce: number }) =>
  `${e.id}@${e.version}/${e.versionNonce}`;

// ---- rule 18: a gesture's release bumps above what it held back ----

/**
 * CLAUDE.md rule 18: while an element is in activeIds the highest remote version is
 * remembered, so the local release bumps above it. A gesture commit at or below a version it
 * held back can lose the tie-break (the gesture is silently dropped) or overwrite a newer edit.
 */
export function checkReleaseAboveHeld(client: number, commits: readonly CommitRecord[]): Failure[] {
  const bad = commits.filter(
    (r) => r.wasActive && r.heldMaxVersion !== null && r.version <= r.heldMaxVersion,
  );
  return bad.slice(0, 1).map((r) => ({
    invariant: "a-no-lost-writes",
    label: "KNOWN-RULE18: RELEASE_NOT_ABOVE_HELD_REMOTE",
    rule: "CLAUDE.md rule 18 (the highest held-back remote version is remembered; the release bumps above it)",
    client,
    detail: {
      id: r.id,
      committed: r.version,
      heldBack: r.heldMaxVersion,
      cause: r.cause,
      count: bad.length,
    },
  }));
}

// ---- 4. versions never go down ----

export function checkVersionDrops(client: number, drops: readonly VersionDrop[]): Failure[] {
  return drops
    .filter((drop) => !drop.inReset)
    .slice(0, 5)
    .map((drop) => ({
      invariant: "4-versions-monotonic",
      label: "VERSION_WENT_DOWN",
      rule: "LLD 7.2 / 8.9 (remote updates go through shouldAccept; commit bumps from the stored version)",
      client,
      detail: drop,
    }));
}

// ---- a. no lost writes ----

/**
 * Each element's final version is at least the highest version an authorized editor
 * committed, unless that client later had a documented server-wins reset (refused change,
 * role downgrade) or lost access.
 */
export function checkLostWrites(
  scene: ReadonlyMap<string, CanvasElement>,
  clients: readonly {
    index: number;
    commits: readonly CommitRecord[];
    resets: readonly number[];
    lostAccessAt: number | null;
    /**
     * Stopped for good (a 401 goes to sign-in, no rejoin): only the copies it SENT before the
     * stop (delivered to the server) are checked. What it made offline, or after the stop,
     * can never be sent.
     */
    sentBeforeStop?: ReadonlySet<string>;
  }[],
): Failure[] {
  const failures: Failure[] = [];
  for (const client of clients) {
    const lastReset = client.resets.length ? Math.max(...client.resets) : -1;
    const best = new Map<string, CommitRecord>();
    for (const record of client.commits) {
      const editor = (role: Role | null) => role === "OWNER" || role === "EDITOR";
      if (!editor(record.storeRole) || !editor(record.dbRole)) continue;
      if (record.t <= lastReset) continue;
      if (client.lostAccessAt !== null && record.t <= client.lostAccessAt) continue;
      if (client.sentBeforeStop && !client.sentBeforeStop.has(copyKey(record))) continue;
      const seen = best.get(record.id);
      if (!seen || record.version > seen.version) best.set(record.id, record);
    }
    for (const record of best.values()) {
      const final = scene.get(record.id);
      if (final && final.version >= record.version) continue;
      failures.push({
        invariant: "a-no-lost-writes",
        label: "LOST_WRITE",
        rule: "LLD 6.5 / 6.7 (an accepted edit is stored, or resent after a reconnect)",
        client: client.index,
        detail: {
          id: record.id,
          committed: `v${record.version} (${record.cause}) at ${record.t} ms`,
          final: describeElement(final),
        },
      });
      if (failures.length > 10) return failures;
    }
  }
  return failures;
}

// ---- a deleted canvas (LLD 6.7, task 4.7 G5) ----

/**
 * After a canvas is deleted every client stops on the 4404: "not_found" ("deleted by the
 * owner") when it was joined on the connection that got the 4404 (a room_state arrived on
 * it), "unavailable" (the neutral text) only when that 4404 answered a rejoin.
 */
export function checkDeleteStops(
  stops: readonly { client: number; reason: string | null; joined: boolean | null }[],
): Failure[] {
  const failures: Failure[] = [];
  for (const stop of stops) {
    const stopped404 = stop.reason === "not_found" || stop.reason === "unavailable";
    if (!stopped404 || stop.joined === null) {
      failures.push({
        invariant: "5-errors",
        label: "CANVAS_DELETE_NOT_SEEN",
        rule: "LLD 6.8 (canvas-deleted closes every client with 4404)",
        client: stop.client,
        detail: stop,
      });
      continue;
    }
    const expected = stop.joined ? "not_found" : "unavailable";
    if (stop.reason === expected) continue;
    failures.push({
      invariant: "5-errors",
      label: "WRONG_DELETE_STOP",
      rule: "LLD 6.7 (4404 in the room: deleted by the owner; 4404 at a rejoin: unavailable)",
      client: stop.client,
      detail: { ...stop, expected },
    });
  }
  return failures;
}

// ---- metrics ----

/** Live arrows whose binding points at a missing or deleted shape, or not at its anchor. */
export function detachedArrows(scene: ReadonlyMap<string, CanvasElement>): number {
  let count = 0;
  for (const element of scene.values()) {
    if (element.isDeleted || element.type !== "arrow") continue;
    const points = linearPointsInScene(element);
    const ends = [
      [element.startBinding, points[0]],
      [element.endBinding, points[points.length - 1]],
    ] as const;
    for (const [binding, point] of ends) {
      if (!binding || !point) continue;
      const target = scene.get(binding.elementId);
      if (!target || target.isDeleted) {
        count++;
        break;
      }
      const anchor = getAnchorPoint(target, binding.anchor);
      if (Math.hypot(anchor.x - point.x, anchor.y - point.y) > 2) {
        count++;
        break;
      }
    }
  }
  return count;
}
