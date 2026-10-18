import {
  MAX_CANVAS_BYTES,
  MAX_CANVAS_ELEMENTS,
  MAX_STORED_ELEMENTS,
  mergeElements,
  TOMBSTONE_TTL_MS,
  type CanvasElement,
} from "@repo/common";

// A room's live scene: elements by id plus each element's serialized size, so the 20 MB
// cap is checked without stringifying the whole canvas on every update. Scenes are values:
// every function returns a new one and never changes its input.

export type SceneLimits = {
  /** Live (not deleted) elements. */
  maxLive: number;
  /** Live elements plus tombstones. */
  maxStored: number;
  /** Bytes of the serialized elements array. */
  maxBytes: number;
};

export const DEFAULT_SCENE_LIMITS: SceneLimits = {
  maxLive: MAX_CANVAS_ELEMENTS,
  maxStored: MAX_STORED_ELEMENTS,
  maxBytes: MAX_CANVAS_BYTES,
};

export interface Scene {
  readonly elements: ReadonlyMap<string, CanvasElement>;
  readonly sizes: ReadonlyMap<string, number>;
  /** Bytes of `JSON.stringify(sceneElements(scene))`. */
  readonly bytes: number;
}

const sizeOf = (element: CanvasElement) => Buffer.byteLength(JSON.stringify(element));

/** Brackets plus a comma between elements. */
const arrayBytes = (sum: number, count: number) => sum + 2 + Math.max(0, count - 1);

function build(elements: Map<string, CanvasElement>, sizes: Map<string, number>): Scene {
  let sum = 0;
  for (const size of sizes.values()) sum += size;
  return { elements, sizes, bytes: arrayBytes(sum, elements.size) };
}

export function createScene(elements: Iterable<CanvasElement>): Scene {
  const map = new Map<string, CanvasElement>();
  const sizes = new Map<string, number>();
  for (const element of elements) {
    map.set(element.id, element);
    sizes.set(element.id, sizeOf(element));
  }
  return build(map, sizes);
}

export const sceneElements = (scene: Scene): CanvasElement[] => [...scene.elements.values()];

export function liveCount(scene: Scene): number {
  let count = 0;
  for (const element of scene.elements.values()) if (!element.isDeleted) count++;
  return count;
}

export type ApplyResult =
  | {
      ok: true;
      scene: Scene;
      /** Incoming elements that won: broadcast to the other clients. */
      accepted: CanvasElement[];
      /** Server copies that beat a stale incoming one: sent back to the sender. */
      rejected: CanvasElement[];
      /** Old tombstones dropped to stay under maxStored. */
      pruned: number;
    }
  | { ok: false; code: "CANVAS_FULL" };

const FULL = { ok: false, code: "CANVAS_FULL" } as const;

/**
 * Merges one elements_update with `mergeElements` (LLD 6.6). The whole message is refused
 * (CANVAS_FULL) if it would raise the live count above maxLive, or leave the scene above
 * maxStored after pruning the oldest tombstones (never ones accepted in this message), or
 * above maxBytes.
 */
export function applyElementsUpdate(
  scene: Scene,
  incoming: readonly CanvasElement[],
  limits: SceneLimits = DEFAULT_SCENE_LIMITS,
): ApplyResult {
  const { elements, accepted, rejected } = mergeElements(scene.elements, incoming);
  if (accepted.length === 0) return { ok: true, scene, accepted, rejected, pruned: 0 };

  // Each id once: a message may carry the same id more than once.
  const changedIds = new Set(accepted.map((element) => element.id));
  const before = liveCount(scene);
  let after = before;
  for (const id of changedIds) {
    if (scene.elements.get(id)?.isDeleted === false) after--;
    if (elements.get(id)?.isDeleted === false) after++;
  }
  if (after > limits.maxLive && after > before) return FULL;

  const sizes = new Map(scene.sizes);
  for (const id of changedIds) {
    const element = elements.get(id);
    if (element) sizes.set(id, sizeOf(element));
  }

  let pruned = 0;
  if (elements.size > limits.maxStored) {
    const tombstones = [...elements.values()]
      .filter((element) => element.isDeleted && !changedIds.has(element.id))
      .sort((a, b) => a.updatedAt - b.updatedAt);
    for (const tombstone of tombstones) {
      if (elements.size <= limits.maxStored) break;
      elements.delete(tombstone.id);
      sizes.delete(tombstone.id);
      pruned++;
    }
    if (elements.size > limits.maxStored) return FULL;
  }

  const next = build(elements, sizes);
  if (next.bytes > limits.maxBytes && next.bytes > scene.bytes) return FULL;
  return { ok: true, scene: next, accepted, rejected, pruned };
}

/**
 * Drops tombstones older than `ttlMs` by their client-set updatedAt. A future updatedAt
 * (client clock ahead) counts as now, so it is never pruned early.
 */
export function pruneExpiredTombstones(
  scene: Scene,
  now: number,
  ttlMs: number = TOMBSTONE_TTL_MS,
): { scene: Scene; pruned: number } {
  const expired = [...scene.elements.values()].filter(
    (element) => element.isDeleted && now - Math.min(element.updatedAt, now) > ttlMs,
  );
  if (expired.length === 0) return { scene, pruned: 0 };
  const elements = new Map(scene.elements);
  const sizes = new Map(scene.sizes);
  for (const element of expired) {
    elements.delete(element.id);
    sizes.delete(element.id);
  }
  return { scene: build(elements, sizes), pruned: expired.length };
}
