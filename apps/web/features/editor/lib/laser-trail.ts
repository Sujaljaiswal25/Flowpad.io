import type { Point } from "@repo/common";

// The laser pointer's trail (PRD COL-11, LLD 8.5 item 8): a stroke that fades out a moment
// after it is drawn. Never an element: never committed, never in history, never exported.
// Points are scene coordinates (the trail stays on the drawing when the view pans); widths
// are screen px (the renderer divides by the zoom). Pure: the clock and zoom are passed in.

/** A point fades out over this long after it was drawn (ms). */
export const LASER_DECAY_MS = 1000;
/** Trail width at the pointer, in screen px. */
export const LASER_WIDTH_PX = 5;
/** Points closer than this to the previous one (screen px) are skipped. */
export const LASER_MIN_STEP_PX = 1;
/** At most this many points per stroke; the oldest are dropped. */
export const LASER_MAX_POINTS = 1000;
/** The key of this user's own trail (remote trails use the user id). */
export const LOCAL_LASER_KEY = "local";

/** The one clock for laser points and their fading (monotonic, ms). */
export const laserClock = (): number => performance.now();

export interface LaserPoint {
  x: number;
  y: number;
  /** When it was drawn (ms, the caller's clock). */
  t: number;
}

/** One piece of a trail, scene coordinates. Zero length (x1 = x2, y1 = y2) is a dot. */
export interface LaserSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Screen px. */
  width: number;
}

interface LaserStroke {
  points: LaserPoint[];
  /** When the pointer let go (ms), or null while it is still down. */
  endedAt: number | null;
  /** prefers-reduced-motion when the stroke began: no shrinking tail, removed at once. */
  still: boolean;
}

export interface LaserTrails {
  /** Adds a point to the open stroke of `key`, starting one if none is open. */
  add(key: string, point: Point, now: number, zoom: number): void;
  /** The pointer let go: the open stroke of `key` fades out like the rest. */
  end(key: string, now: number): void;
  /** Drops what has faded. True while something is left to draw. */
  prune(now: number): boolean;
  /** What to draw now: one entry per stroke that has something to show, oldest first. */
  segments(now: number): { key: string; segments: LaserSegment[] }[];
  /** Called after every added point (the renderer starts its frame loop). */
  subscribe(listener: () => void): () => void;
}

function widthAt(point: LaserPoint, now: number, still: boolean): number {
  if (still) return LASER_WIDTH_PX;
  const life = 1 - (now - point.t) / LASER_DECAY_MS;
  return LASER_WIDTH_PX * Math.min(1, Math.max(0, life));
}

/**
 * The segments of one stroke: each as wide as the mean of its two ends, so the trail is
 * widest at the pointer and thins out towards its oldest point. A lone point is a dot.
 * Invisible (zero width) pieces are left out.
 */
export function laserSegments(
  points: readonly LaserPoint[],
  now: number,
  still: boolean,
): LaserSegment[] {
  const first = points[0];
  if (!first) return [];
  if (points.length === 1) {
    const width = widthAt(first, now, still);
    return width > 0 ? [{ x1: first.x, y1: first.y, x2: first.x, y2: first.y, width }] : [];
  }
  const segments: LaserSegment[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const width = (widthAt(a, now, still) + widthAt(b, now, still)) / 2;
    if (width > 0) segments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, width });
  }
  return segments;
}

/** Whether a stroke has gone for good (it is then removed). */
function isGone(stroke: LaserStroke, now: number): boolean {
  if (stroke.endedAt === null) return false;
  return stroke.still ? now - stroke.endedAt >= LASER_DECAY_MS : stroke.points.length === 0;
}

/** Drops the points that have faded (points are in time order). */
function dropFaded(stroke: LaserStroke, now: number): void {
  if (stroke.still) return;
  const alive = stroke.points.findIndex((p) => now - p.t < LASER_DECAY_MS);
  if (alive === -1) stroke.points.length = 0;
  else if (alive > 0) stroke.points.splice(0, alive);
}

/**
 * The trails of everyone pointing a laser, keyed by LOCAL_LASER_KEY or a user id. Strokes
 * are mutated in place (a trail adds a point per pointer move); only `segments` allocates.
 */
export function createLaserTrails(options: { reducedMotion?: () => boolean } = {}): LaserTrails {
  const reducedMotion = options.reducedMotion ?? (() => false);
  const strokes = new Map<string, LaserStroke[]>();
  const listeners = new Set<() => void>();

  const openStroke = (key: string): LaserStroke => {
    const list = strokes.get(key) ?? [];
    strokes.set(key, list);
    const last = list.at(-1);
    if (last && last.endedAt === null) return last;
    const stroke: LaserStroke = { points: [], endedAt: null, still: reducedMotion() };
    list.push(stroke);
    return stroke;
  };

  return {
    add(key, point, now, zoom) {
      const stroke = openStroke(key);
      const last = stroke.points.at(-1);
      const minStep = LASER_MIN_STEP_PX / zoom;
      if (last && Math.hypot(point.x - last.x, point.y - last.y) < minStep) return;
      stroke.points.push({ x: point.x, y: point.y, t: now });
      const excess = stroke.points.length - LASER_MAX_POINTS;
      if (excess > 0) stroke.points.splice(0, excess);
      for (const listener of listeners) listener();
    },

    end(key, now) {
      const list = strokes.get(key);
      const last = list?.at(-1);
      if (!list || !last || last.endedAt !== null) return;
      last.endedAt = now;
      if (last.points.length === 0) list.pop();
      if (list.length === 0) strokes.delete(key);
    },

    prune(now) {
      let visible = false;
      for (const [key, list] of strokes) {
        for (const stroke of list) dropFaded(stroke, now);
        const kept = list.filter((stroke) => !isGone(stroke, now));
        if (kept.length === 0) strokes.delete(key);
        else if (kept.length !== list.length) strokes.set(key, kept);
        if (kept.some((stroke) => stroke.points.length > 0)) visible = true;
      }
      return visible;
    },

    segments(now) {
      const result: { key: string; segments: LaserSegment[] }[] = [];
      for (const [key, list] of strokes) {
        for (const stroke of list) {
          const segments = laserSegments(stroke.points, now, stroke.still);
          if (segments.length > 0) result.push({ key, segments });
        }
      }
      return result;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
