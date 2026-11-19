import { createElement } from "@repo/common";
import type { Point } from "@repo/common";
import { describe, expect, it } from "vitest";
import { eraserSamples, erasableAlong } from "./eraser";
import { HIT_TOLERANCE_PX } from "./selection";

const p = (x: number, y: number): Point => ({ x, y });

describe("eraserSamples", () => {
  it.each([0.1, 1, 10])(
    "at zoom %s steps are at most half the hit tolerance, ends included",
    (scale) => {
      const from = p(0, 0);
      const to = p(500 / scale, 300 / scale);
      const samples = eraserSamples(from, to, scale);
      expect(samples[0]).toEqual(from);
      expect(samples[samples.length - 1]).toEqual(to);
      const maxStep = HIT_TOLERANCE_PX / scale / 2;
      for (let i = 1; i < samples.length; i++) {
        const a = samples[i - 1] as Point;
        const b = samples[i] as Point;
        expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThanOrEqual(maxStep + 1e-9);
      }
    },
  );

  it("a press without movement is one sample", () => {
    expect(eraserSamples(p(3, 4), p(3, 4), 1)).toEqual([p(3, 4)]);
  });
});

describe("erasableAlong", () => {
  const thinLine = createElement({
    type: "line",
    id: "line",
    x: 100,
    y: 0,
    width: 0,
    height: 100,
    strokeWidth: 1,
    points: [
      [0, 0],
      [0, 100],
    ],
  });

  it("hits an element the pointer passed over between two events (fast drag)", () => {
    expect(erasableAlong([thinLine], p(0, 50), p(200, 50), 1)).toEqual(["line"]);
  });

  it("misses elements away from the path", () => {
    expect(erasableAlong([thinLine], p(0, 200), p(200, 200), 1)).toEqual([]);
  });

  it("skips locked and deleted elements", () => {
    const locked = { ...thinLine, id: "locked", locked: true };
    const deleted = { ...thinLine, id: "deleted", isDeleted: true };
    expect(erasableAlong([locked, deleted], p(0, 50), p(200, 50), 1)).toEqual([]);
  });

  it("transparent shapes are erased by their outline only; filled ones by their inside too", () => {
    const box = { x: 0, y: 0, width: 100, height: 100 };
    const hollow = createElement({ type: "rectangle", id: "hollow", ...box });
    const filled = createElement({ type: "rectangle", id: "filled", ...box, fillColor: "#ffc9c9" });
    expect(erasableAlong([hollow, filled], p(50, 50), p(50, 50), 1)).toEqual(["filled"]);
    expect(erasableAlong([hollow], p(50, 50), p(50, -20), 1)).toEqual(["hollow"]);
  });

  it("uses the screen tolerance (divided by the zoom)", () => {
    // 8 scene px from the line: outside 6 px (+ half stroke) at 100%, inside at 50% (12 px).
    expect(erasableAlong([thinLine], p(92, 50), p(92, 50), 1)).toEqual([]);
    expect(erasableAlong([thinLine], p(92, 50), p(92, 50), 0.5)).toEqual(["line"]);
  });

  it("freedraw strokes are erased along their path", () => {
    const stroke = createElement({
      type: "freedraw",
      id: "stroke",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      points: [
        [0, 0],
        [100, 100],
      ],
    });
    expect(erasableAlong([stroke], p(50, 50), p(50, 50), 1)).toEqual(["stroke"]);
    expect(erasableAlong([stroke], p(90, 10), p(90, 10), 1)).toEqual([]);
  });

  it("a filled pill is erased inside its curve, not in the empty box corner", () => {
    const pill = createElement({
      type: "rectangle",
      id: "pill",
      width: 200,
      height: 100,
      roundness: 10_000_000,
      fillColor: "#a5d8ff",
    });
    // (8, 8) is 9.4 outside the curve around (50, 50): beyond the 7-unit band.
    expect(erasableAlong([pill], p(0, 0), p(8, 8), 1)).toEqual([]);
    expect(erasableAlong([pill], p(0, 0), p(20, 20), 1)).toEqual(["pill"]);
  });
});
