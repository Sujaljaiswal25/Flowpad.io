import { describe, expect, it } from "vitest";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  sceneToScreen,
  screenToScene,
  stepZoom,
  zoomAtPoint,
} from "./viewport.js";
import type { Point, Viewport } from "./viewport.js";

const identity: Viewport = { x: 0, y: 0, scale: 1 };
const panned: Viewport = { x: 100, y: -50, scale: 2 };

function expectPointClose(actual: Point, expected: Point) {
  expect(actual.x).toBeCloseTo(expected.x, 9);
  expect(actual.y).toBeCloseTo(expected.y, 9);
}

describe("screenToScene and sceneToScreen", () => {
  it("are the identity for the default viewport", () => {
    expect(screenToScene({ x: 12, y: 34 }, identity)).toEqual({ x: 12, y: 34 });
    expect(sceneToScreen({ x: 12, y: 34 }, identity)).toEqual({ x: 12, y: 34 });
  });

  it("follow the LLD formula", () => {
    // ((p.x - vp.x) / vp.scale, (p.y - vp.y) / vp.scale)
    expect(screenToScene({ x: 300, y: 150 }, panned)).toEqual({ x: 100, y: 100 });
    expect(sceneToScreen({ x: 100, y: 100 }, panned)).toEqual({ x: 300, y: 150 });
  });

  it("round-trip for any viewport", () => {
    const viewports: Viewport[] = [
      panned,
      { x: -37.5, y: 12.25, scale: 0.37 },
      { x: 5, y: 5, scale: 9.5 },
    ];
    for (const vp of viewports) {
      const p = { x: 123.4, y: -56.7 };
      expectPointClose(sceneToScreen(screenToScene(p, vp), vp), p);
      expectPointClose(screenToScene(sceneToScreen(p, vp), vp), p);
    }
  });
});

describe("zoomAtPoint", () => {
  const cases: Array<[string, Viewport, Point, number]> = [
    ["zoom in at the origin", identity, { x: 0, y: 0 }, 2],
    ["zoom in off-center", identity, { x: 400, y: 300 }, 1.5],
    ["zoom out off-center from a panned view", panned, { x: 250, y: 75 }, 0.5],
    ["zoom in from a fractional view", { x: -12.3, y: 45.6, scale: 0.73 }, { x: 640, y: 10 }, 3.1],
  ];

  it.each(cases)(
    "keeps the scene point under the pointer fixed: %s",
    (_name, vp, pointer, newScale) => {
      const before = screenToScene(pointer, vp);
      const next = zoomAtPoint(vp, pointer, newScale);
      expect(next.scale).toBe(newScale);
      expectPointClose(screenToScene(pointer, next), before);
    },
  );

  it("clamps the scale to 0.1..10", () => {
    expect([MIN_ZOOM, MAX_ZOOM]).toEqual([0.1, 10]);
    expect(zoomAtPoint(identity, { x: 0, y: 0 }, 50).scale).toBe(10);
    expect(zoomAtPoint(identity, { x: 0, y: 0 }, 0.01).scale).toBe(0.1);
    expect(zoomAtPoint(identity, { x: 0, y: 0 }, -3).scale).toBe(0.1);
  });

  it("keeps the point fixed when the scale is clamped", () => {
    const pointer = { x: 333, y: 222 };
    const before = screenToScene(pointer, panned);
    const next = zoomAtPoint(panned, pointer, 1000);
    expect(next.scale).toBe(MAX_ZOOM);
    expectPointClose(screenToScene(pointer, next), before);
  });

  it("returns the same viewport for a non-finite scale", () => {
    expect(zoomAtPoint(panned, { x: 1, y: 1 }, Number.NaN)).toBe(panned);
    expect(zoomAtPoint(panned, { x: 1, y: 1 }, Number.POSITIVE_INFINITY)).toBe(panned);
  });

  it("zooming in and back out at the same point returns the original viewport", () => {
    const pointer = { x: 510, y: 260 };
    const zoomedIn = zoomAtPoint(panned, pointer, 7);
    const back = zoomAtPoint(zoomedIn, pointer, panned.scale);
    expect(back.scale).toBe(panned.scale);
    expect(back.x).toBeCloseTo(panned.x, 9);
    expect(back.y).toBeCloseTo(panned.y, 9);
  });
});

describe("stepZoom", () => {
  it("moves in 10% steps", () => {
    expect(stepZoom(1, 1)).toBeCloseTo(1.1, 10);
    expect(stepZoom(1, -1)).toBeCloseTo(0.9, 10);
    expect(stepZoom(2.5, 1)).toBeCloseTo(2.6, 10);
  });

  it("snaps an in-between scale to the next step in that direction", () => {
    expect(stepZoom(0.93, 1)).toBeCloseTo(1, 10);
    expect(stepZoom(0.93, -1)).toBeCloseTo(0.9, 10);
    expect(stepZoom(1.2163, 1)).toBeCloseTo(1.3, 10);
    expect(stepZoom(1.2163, -1)).toBeCloseTo(1.2, 10);
  });

  it("is not thrown off by floating point noise", () => {
    expect(stepZoom(1.1 + 1e-12, 1)).toBeCloseTo(1.2, 10);
    expect(stepZoom(0.7 - 1e-12, -1)).toBeCloseTo(0.6, 10);
  });

  it("clamps to the zoom limits", () => {
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(9.95, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
    expect(stepZoom(0.12, -1)).toBeCloseTo(MIN_ZOOM, 10);
  });
});
