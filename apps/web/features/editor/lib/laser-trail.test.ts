import { describe, expect, it, vi } from "vitest";
import type { RemoteCursor, RemoteCursors } from "@/shared/sync/sync-adapter";
import {
  LASER_DECAY_MS,
  LASER_MAX_POINTS,
  LASER_SMOOTH_STEPS,
  LASER_WIDTH_PX,
  LOCAL_LASER_KEY,
  createLaserTrails,
  followRemoteCursors,
  laserSegments,
  smoothLaserPoints,
} from "./laser-trail";
import type { LaserPoint } from "./laser-trail";

const at = (x: number, y: number) => ({ x, y });

/** All segments of one key, strokes flattened. */
function segmentsOf(trails: ReturnType<typeof createLaserTrails>, key: string, now: number) {
  return trails
    .segments(now)
    .filter((entry) => entry.key === key)
    .flatMap((entry) => entry.segments);
}

describe("createLaserTrails: adding points", () => {
  it("starts a stroke with the first point and joins the next ones to it", () => {
    const trails = createLaserTrails();
    trails.add(LOCAL_LASER_KEY, at(0, 0), 0, 1);
    trails.add(LOCAL_LASER_KEY, at(10, 0), 10, 1);
    trails.add(LOCAL_LASER_KEY, at(20, 0), 20, 1);
    const segments = segmentsOf(trails, LOCAL_LASER_KEY, 20);
    expect(segments.map((s) => [s.x1, s.x2])).toEqual([
      [0, 10],
      [10, 20],
    ]);
  });

  it("skips points closer than 1 screen px to the last one (zoom-aware)", () => {
    const trails = createLaserTrails();
    trails.add(LOCAL_LASER_KEY, at(0, 0), 0, 2);
    trails.add(LOCAL_LASER_KEY, at(0.4, 0), 1, 2); // 0.8 px on screen: skipped
    trails.add(LOCAL_LASER_KEY, at(0.6, 0), 2, 2); // 1.2 px on screen: kept
    expect(segmentsOf(trails, LOCAL_LASER_KEY, 2).map((s) => s.x2)).toEqual([0.6]);
  });

  it("never joins two strokes: after end, the next point starts a new one", () => {
    const trails = createLaserTrails();
    trails.add(LOCAL_LASER_KEY, at(0, 0), 0, 1);
    trails.add(LOCAL_LASER_KEY, at(10, 0), 10, 1);
    trails.end(LOCAL_LASER_KEY, 20);
    trails.add(LOCAL_LASER_KEY, at(100, 100), 30, 1);
    trails.add(LOCAL_LASER_KEY, at(110, 100), 40, 1);
    const segments = segmentsOf(trails, LOCAL_LASER_KEY, 40);
    expect(segments).toHaveLength(2);
    // No segment crosses from the first stroke (x <= 10) to the second (x >= 100).
    for (const s of segments) expect(Math.abs(s.x2 - s.x1)).toBeLessThanOrEqual(10);
  });

  it("keeps only the newest LASER_MAX_POINTS points of a stroke", () => {
    const trails = createLaserTrails();
    for (let i = 0; i < LASER_MAX_POINTS + 10; i++) trails.add(LOCAL_LASER_KEY, at(i * 2, 0), 0, 1);
    const segments = segmentsOf(trails, LOCAL_LASER_KEY, 0);
    expect(segments).toHaveLength(LASER_MAX_POINTS - 1);
    expect(segments[0]!.x1).toBe(20);
  });

  it("keeps the trails of different keys apart", () => {
    const trails = createLaserTrails();
    trails.add(LOCAL_LASER_KEY, at(0, 0), 0, 1);
    trails.add(LOCAL_LASER_KEY, at(10, 0), 1, 1);
    trails.add("ada", at(500, 0), 1, 1);
    trails.add("ada", at(510, 0), 2, 1);
    expect(segmentsOf(trails, LOCAL_LASER_KEY, 2).map((s) => s.x1)).toEqual([0]);
    // A remote trail is smoothed into several pieces, all between its own two points.
    for (const s of segmentsOf(trails, "ada", 2)) {
      expect(Math.min(s.x1, s.x2)).toBeGreaterThanOrEqual(500);
      expect(Math.max(s.x1, s.x2)).toBeLessThanOrEqual(510);
    }
  });

  it("tells subscribers about every new point, until they unsubscribe", () => {
    const trails = createLaserTrails();
    const listener = vi.fn();
    const unsubscribe = trails.subscribe(listener);
    trails.add(LOCAL_LASER_KEY, at(0, 0), 0, 1);
    trails.add(LOCAL_LASER_KEY, at(10, 0), 1, 1);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    trails.add(LOCAL_LASER_KEY, at(20, 0), 2, 1);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("createLaserTrails: fading", () => {
  it("drops points LASER_DECAY_MS after they were drawn, and says when nothing is left", () => {
    const trails = createLaserTrails();
    trails.add(LOCAL_LASER_KEY, at(0, 0), 0, 1);
    trails.add(LOCAL_LASER_KEY, at(10, 0), 500, 1);
    expect(trails.prune(LASER_DECAY_MS - 1)).toBe(true);
    expect(segmentsOf(trails, LOCAL_LASER_KEY, LASER_DECAY_MS - 1)).toHaveLength(1);
    // The first point has faded: only a dot is left at the second one.
    expect(trails.prune(LASER_DECAY_MS)).toBe(true);
    expect(segmentsOf(trails, LOCAL_LASER_KEY, LASER_DECAY_MS)).toEqual([
      expect.objectContaining({ x1: 10, x2: 10 }),
    ]);
    expect(trails.prune(500 + LASER_DECAY_MS)).toBe(false);
    expect(trails.segments(500 + LASER_DECAY_MS)).toEqual([]);
  });

  it("an ended stroke fades out like the rest and is then gone", () => {
    const trails = createLaserTrails();
    trails.add(LOCAL_LASER_KEY, at(0, 0), 0, 1);
    trails.add(LOCAL_LASER_KEY, at(10, 0), 10, 1);
    trails.end(LOCAL_LASER_KEY, 10);
    expect(trails.prune(200)).toBe(true);
    expect(trails.prune(10 + LASER_DECAY_MS)).toBe(false);
    expect(trails.segments(10 + LASER_DECAY_MS)).toEqual([]);
  });

  it("a pointer held still until its trail faded draws again when it moves on", () => {
    const trails = createLaserTrails();
    trails.add(LOCAL_LASER_KEY, at(0, 0), 0, 1);
    expect(trails.prune(LASER_DECAY_MS)).toBe(false);
    trails.add(LOCAL_LASER_KEY, at(10, 0), LASER_DECAY_MS + 1, 1);
    trails.add(LOCAL_LASER_KEY, at(20, 0), LASER_DECAY_MS + 2, 1);
    // Only the new points: nothing reaches back to the faded one at x = 0.
    expect(
      segmentsOf(trails, LOCAL_LASER_KEY, LASER_DECAY_MS + 2).map((s) => [s.x1, s.x2]),
    ).toEqual([[10, 20]]);
  });

  it("end on a key with nothing drawn does nothing", () => {
    const trails = createLaserTrails();
    trails.end("nobody", 0);
    expect(trails.prune(0)).toBe(false);
    expect(trails.segments(0)).toEqual([]);
  });
});

describe("createLaserTrails: reduced motion", () => {
  const reduced = () => createLaserTrails({ reducedMotion: () => true });

  it("keeps the whole stroke at full width while the pointer is down", () => {
    const trails = reduced();
    trails.add(LOCAL_LASER_KEY, at(0, 0), 0, 1);
    trails.add(LOCAL_LASER_KEY, at(10, 0), 10, 1);
    const later = 10 * LASER_DECAY_MS;
    expect(trails.prune(later)).toBe(true);
    expect(segmentsOf(trails, LOCAL_LASER_KEY, later)).toEqual([
      expect.objectContaining({ x1: 0, x2: 10, width: LASER_WIDTH_PX }),
    ]);
  });

  it("removes the stroke at once LASER_DECAY_MS after it ended, never shrinking", () => {
    const trails = reduced();
    trails.add(LOCAL_LASER_KEY, at(0, 0), 0, 1);
    trails.add(LOCAL_LASER_KEY, at(10, 0), 10, 1);
    trails.end(LOCAL_LASER_KEY, 5000);
    expect(trails.prune(5000 + LASER_DECAY_MS - 1)).toBe(true);
    expect(segmentsOf(trails, LOCAL_LASER_KEY, 5000 + LASER_DECAY_MS - 1)[0]!.width).toBe(
      LASER_WIDTH_PX,
    );
    expect(trails.prune(5000 + LASER_DECAY_MS)).toBe(false);
    expect(trails.segments(5000 + LASER_DECAY_MS)).toEqual([]);
  });
});

describe("laserSegments", () => {
  const points: LaserPoint[] = [
    { x: 0, y: 0, t: 0 },
    { x: 10, y: 0, t: 400 },
    { x: 20, y: 0, t: 800 },
  ];

  it("tapers: the newest segment is the widest, older ones are thinner", () => {
    const [older, newer] = laserSegments(points, 800, false);
    expect(newer!.width).toBeGreaterThan(older!.width);
    expect(newer!.width).toBeLessThanOrEqual(LASER_WIDTH_PX);
  });

  it("gives the full width at the pointer and nothing for a faded point", () => {
    const fresh = laserSegments([{ x: 0, y: 0, t: 100 }], 100, false);
    expect(fresh).toEqual([{ x1: 0, y1: 0, x2: 0, y2: 0, width: LASER_WIDTH_PX }]);
    expect(laserSegments([{ x: 0, y: 0, t: 0 }], LASER_DECAY_MS, false)).toEqual([]);
  });

  it("widths are screen px: the same at any zoom (the renderer divides by the zoom)", () => {
    const trails = createLaserTrails();
    trails.add("near", at(0, 0), 0, 4);
    trails.add("near", at(10, 0), 0, 4);
    trails.add("far", at(0, 0), 0, 0.25);
    trails.add("far", at(10, 0), 0, 0.25);
    expect(segmentsOf(trails, "near", 0)[0]!.width).toBe(segmentsOf(trails, "far", 0)[0]!.width);
  });

  it("a single point is one zero-length segment (drawn as a dot)", () => {
    const [dot] = laserSegments([{ x: 5, y: 6, t: 0 }], 0, false);
    expect(dot).toMatchObject({ x1: 5, y1: 6, x2: 5, y2: 6 });
  });

  it("with reduced motion every segment has the full width", () => {
    for (const s of laserSegments(points, 900, true)) expect(s.width).toBe(LASER_WIDTH_PX);
  });
});

describe("smoothLaserPoints (remote trails arrive about 20 times per second)", () => {
  const corner: LaserPoint[] = [
    { x: 0, y: 0, t: 0 },
    { x: 100, y: 0, t: 50 },
    { x: 100, y: 100, t: 100 },
  ];

  it("passes through every original point, with LASER_SMOOTH_STEPS pieces between two", () => {
    const smooth = smoothLaserPoints(corner, LASER_SMOOTH_STEPS);
    expect(smooth).toHaveLength((corner.length - 1) * LASER_SMOOTH_STEPS + 1);
    corner.forEach((p, i) => expect(smooth[i * LASER_SMOOTH_STEPS]).toEqual(p));
  });

  it("rounds a corner: points between two samples leave the straight chord", () => {
    const smooth = smoothLaserPoints(corner, 4);
    // The next point (100, 100) pulls the curve between (0, 0) and (100, 0) off the line y = 0.
    expect(smooth.slice(1, 4).some((p) => Math.abs(p.y) > 0.5)).toBe(true);
  });

  it("keeps a straight, evenly sampled line straight", () => {
    const line: LaserPoint[] = [0, 1, 2, 3].map((i) => ({ x: i * 10, y: 5, t: i * 50 }));
    for (const p of smoothLaserPoints(line, 4)) expect(p.y).toBeCloseTo(5);
  });

  it("interpolates the time too, so the taper stays smooth", () => {
    const smooth = smoothLaserPoints(corner, 2);
    expect(smooth.map((p) => p.t)).toEqual([0, 25, 50, 75, 100]);
  });

  it("leaves zero or one point as it is", () => {
    expect(smoothLaserPoints([], 4)).toEqual([]);
    expect(smoothLaserPoints([{ x: 1, y: 2, t: 3 }], 4)).toEqual([{ x: 1, y: 2, t: 3 }]);
  });
});

describe("followRemoteCursors (PRD COL-11: other users' lasers)", () => {
  const cursor = (x: number, laser = false, stale = false): RemoteCursor => ({
    x,
    y: 0,
    lastSeen: 0,
    stale,
    ...(laser ? { laser: true } : {}),
  });
  const map = (entries: [string, RemoteCursor][]): RemoteCursors => new Map(entries);

  /** Feeds a sequence of cursor maps, as the store would publish them. */
  function feed(trails: ReturnType<typeof createLaserTrails>, maps: RemoteCursors[]) {
    let prev: RemoteCursors = new Map();
    maps.forEach((next, i) => {
      followRemoteCursors(trails, prev, next, i, 1);
      prev = next;
    });
  }

  it("draws a trail along a user's laser points, keyed by the user id", () => {
    const trails = createLaserTrails();
    feed(trails, [map([["ada", cursor(0, true)]]), map([["ada", cursor(10, true)]])]);
    expect(trails.isDrawing("ada")).toBe(true);
    expect(segmentsOf(trails, "ada", 2).length).toBeGreaterThan(0);
    expect(segmentsOf(trails, LOCAL_LASER_KEY, 2)).toEqual([]);
  });

  it("a plain pointer draws nothing", () => {
    const trails = createLaserTrails();
    feed(trails, [map([["ada", cursor(0)]]), map([["ada", cursor(10)]])]);
    expect(trails.isDrawing("ada")).toBe(false);
    expect(trails.segments(2)).toEqual([]);
  });

  it("the first plain point ends the stroke at that point; the next laser starts a new one", () => {
    const trails = createLaserTrails();
    feed(trails, [
      map([["ada", cursor(0, true)]]),
      map([["ada", cursor(10, true)]]),
      map([["ada", cursor(20)]]), // let go here: the stroke reaches x = 20, then ends
      map([["ada", cursor(500)]]), // hovering: nothing
      map([["ada", cursor(600, true)]]),
      map([["ada", cursor(610, true)]]),
    ]);
    const segments = segmentsOf(trails, "ada", 6);
    expect(Math.max(...segments.filter((s) => s.x2 < 100).map((s) => s.x2))).toBeCloseTo(20);
    // Nothing joins the two strokes, and the hover point is never drawn.
    for (const s of segments) expect(Math.abs(s.x2 - s.x1)).toBeLessThan(100);
  });

  it("a cursor that goes away (cursor_left, user_left, disconnect) ends its stroke", () => {
    const trails = createLaserTrails();
    feed(trails, [map([["ada", cursor(0, true)]]), map([])]);
    expect(trails.isDrawing("ada")).toBe(false);
  });

  it("an unchanged cursor or one only marked stale adds no point", () => {
    const trails = createLaserTrails();
    const listener = vi.fn();
    trails.subscribe(listener);
    const first = cursor(0, true);
    const prev = map([["ada", first]]);
    followRemoteCursors(trails, new Map(), prev, 0, 1);
    expect(listener).toHaveBeenCalledTimes(1);
    followRemoteCursors(trails, prev, map([["ada", first]]), 1, 1);
    followRemoteCursors(trails, prev, map([["ada", { ...first, x: 50, stale: true }]]), 2, 1);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("smooths remote strokes (more pieces than samples) but never the local one", () => {
    const trails = createLaserTrails();
    for (const [i, x] of [0, 10, 20].entries()) {
      trails.add("ada", at(x, i * 5), i, 1);
      trails.add(LOCAL_LASER_KEY, at(x, i * 5), i, 1);
    }
    expect(segmentsOf(trails, LOCAL_LASER_KEY, 2)).toHaveLength(2);
    expect(segmentsOf(trails, "ada", 2)).toHaveLength(2 * LASER_SMOOTH_STEPS);
  });
});
