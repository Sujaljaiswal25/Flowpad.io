import { createElement } from "@repo/common";
import type { Bounds, CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { fakeMeasure } from "@/shared/test/fake-measure";
import { CULL_MARGIN, createCuller, viewBounds } from "./culling";

// The view is the scene box 0..1000 x 0..1000 (no margin) unless a test says otherwise.
const view: Bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };

describe("viewBounds", () => {
  it("is the visible scene box plus a margin of a fraction of the screen", () => {
    const size = { width: 800, height: 600 };
    expect(viewBounds({ x: 0, y: 0, scale: 1 }, size, 0)).toEqual({
      minX: 0,
      minY: 0,
      maxX: 800,
      maxY: 600,
    });
    // Panned by (-100, -50) on screen and zoomed to 200%: scene 50..450 x 25..325.
    expect(viewBounds({ x: -100, y: -50, scale: 2 }, size, 0.5)).toEqual({
      minX: 50 - 200,
      minY: 25 - 150,
      maxX: 450 + 200,
      maxY: 325 + 150,
    });
    expect(CULL_MARGIN).toBe(0.1);
  });
});

describe("createCuller", () => {
  const at = (id: string, x: number, y: number, extra: Partial<CanvasElement> = {}) =>
    createElement({
      type: "rectangle",
      id,
      x,
      y,
      width: 50,
      height: 50,
      strokeWidth: 2,
      ...extra,
    } as Parameters<typeof createElement>[0]);

  it("keeps elements intersecting the view, in order, and drops the others", () => {
    const cull = createCuller(fakeMeasure);
    const ordered = [at("in", 100, 100), at("far", 5000, 5000), at("also", 900, 900)];
    expect(cull(ordered, view, new Set())).toEqual(["in", "also"]);
  });

  it("keeps an element at the viewport edge, including one whose box is just outside but whose stroke reaches in", () => {
    const cull = createCuller(fakeMeasure);
    const touching = at("touching", 1000, 500); // box starts exactly at the edge
    const strokeIn = at("stroke", 1003, 500, { strokeWidth: 8 }); // box 3 px out, stroke 4 px
    const out = at("out", 1003, 500, { strokeWidth: 2 }); // 3 px out, stroke 1 px
    expect(cull([touching, strokeIn, out], view, new Set())).toEqual(["touching", "stroke"]);
  });

  it("keeps an arrow whose head pokes into the view", () => {
    const cull = createCuller(fakeMeasure);
    const arrow = createElement({
      type: "arrow",
      id: "arrow",
      x: 0,
      y: 1004,
      width: 100,
      height: 0,
      strokeWidth: 2,
      points: [
        [0, 0],
        [100, 0],
      ],
      endArrowhead: "triangle",
    });
    expect(cull([arrow], view, new Set())).toEqual(["arrow"]);
  });

  it("a huge roundness (pill) culls exactly like a sharp rectangle", () => {
    const cull = createCuller(fakeMeasure);
    const pill = { roundness: 10_000_000 };
    const ordered = [
      at("in", 100, 100, pill),
      at("far", 5000, 5000, pill),
      at("stroke", 1003, 500, { ...pill, strokeWidth: 8 }),
      at("out", 1003, 500, pill),
    ];
    expect(cull(ordered, view, new Set())).toEqual(["in", "stroke"]);
  });

  it("always keeps the given ids (selected, moving, edited), wherever they are", () => {
    const cull = createCuller(fakeMeasure);
    expect(cull([at("far", 5000, 5000)], view, new Set(["far"]))).toEqual(["far"]);
  });

  it("returns the same array while the visible ids do not change", () => {
    const cull = createCuller(fakeMeasure);
    const a = at("a", 100, 100);
    const first = cull([a, at("far", 5000, 5000)], view, new Set());
    const panned = { ...view, minX: 10, maxX: 1010 };
    expect(cull([a, at("far", 5000, 5000)], panned, new Set())).toBe(first);
    expect(cull([a, at("b", 200, 200)], panned, new Set())).not.toBe(first);
  });
});
