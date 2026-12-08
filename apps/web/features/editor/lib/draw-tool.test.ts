import { MAX_FREEDRAW_POINTS, canvasElementSchema, createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { DEFAULT_STYLE } from "../store/editor-store";
import { DRAW_TOOLS, finishDraft, isDrawTool, startDraft, updateDraft } from "./draw-tool";
import { newTextElement } from "./text-edit";

const origin = { x: 100, y: 100 };
const style = { ...DEFAULT_STYLE, strokeColor: "#e03131", fillColor: "#ffc9c9", strokeWidth: 4 };

describe("isDrawTool", () => {
  it("is true only for the shape tools", () => {
    expect([...DRAW_TOOLS].sort()).toEqual([
      "arrow",
      "diamond",
      "ellipse",
      "freedraw",
      "line",
      "rectangle",
    ]);
    expect(isDrawTool("rectangle")).toBe(true);
    expect(isDrawTool("selection")).toBe(false);
    expect(isDrawTool("hand")).toBe(false);
    expect(isDrawTool("laser")).toBe(false);
  });
});

describe("startDraft", () => {
  it.each(DRAW_TOOLS)("starts a %s at the scene point with zero size", (tool) => {
    const draft = startDraft(tool, origin, style, []);
    expect(draft).toMatchObject({ type: tool, x: 100, y: 100, width: 0, height: 0, version: 1 });
    expect(canvasElementSchema.safeParse(draft).success).toBe(true);
  });

  it("uses the current style", () => {
    expect(startDraft("rectangle", origin, style, [])).toMatchObject({
      strokeColor: "#e03131",
      fillColor: "#ffc9c9",
      strokeWidth: 4,
      strokeStyle: "solid",
      opacity: 100,
    });
  });

  it("goes above existing elements", () => {
    const existing = [createElement({ type: "rectangle", zIndex: 7 })];
    expect(startDraft("ellipse", origin, style, existing).zIndex).toBe(8);
  });

  it("gives arrows an end arrowhead by default and lines none", () => {
    const arrow = startDraft("arrow", origin, DEFAULT_STYLE, []);
    const line = startDraft("line", origin, DEFAULT_STYLE, []);
    expect(arrow).toMatchObject({ endArrowhead: "arrow" });
    expect(arrow).toMatchObject({ startArrowhead: null });
    expect(line).not.toHaveProperty("endArrowhead");
    expect(line).toMatchObject({
      points: [
        [0, 0],
        [0, 0],
      ],
    });
  });
});

describe("startDraft: corners and arrowheads from currentStyle", () => {
  const chosen = {
    ...DEFAULT_STYLE,
    roundness: 12,
    startArrowhead: "triangle" as const,
    endArrowhead: null,
  };

  it("only the rectangle tool uses roundness", () => {
    expect(startDraft("rectangle", origin, chosen, []).roundness).toBe(12);
    for (const tool of ["ellipse", "diamond", "line", "arrow", "freedraw"] as const) {
      expect(startDraft(tool, origin, chosen, []).roundness).toBeNull();
    }
  });

  it("the text tool ignores roundness and the heads", () => {
    const text = newTextElement(origin, chosen, []);
    expect(text.roundness).toBeNull();
    expect(text).not.toHaveProperty("startArrowhead");
    expect(text).not.toHaveProperty("endArrowhead");
  });

  it("arrows use the chosen heads, and a None end sticks", () => {
    const arrow = startDraft("arrow", origin, chosen, []);
    expect(arrow).toMatchObject({ startArrowhead: "triangle", endArrowhead: null });
    expect(canvasElementSchema.safeParse(arrow).success).toBe(true);
  });

  it("lines and every other tool never get heads", () => {
    for (const tool of ["line", "rectangle", "ellipse", "diamond", "freedraw"] as const) {
      const draft = startDraft(tool, origin, chosen, []);
      expect(draft).not.toHaveProperty("startArrowhead");
      expect(draft).not.toHaveProperty("endArrowhead");
    }
  });
});

describe("updateDraft", () => {
  it("draws boxes in any direction with non-negative size", () => {
    const draft = startDraft("rectangle", origin, style, []);
    expect(updateDraft(draft, origin, { x: 40, y: 160 }, false)).toMatchObject({
      x: 40,
      y: 100,
      width: 60,
      height: 60,
    });
  });

  it.each(["rectangle", "ellipse", "diamond"] as const)("Shift keeps a %s square", (tool) => {
    const draft = startDraft(tool, origin, style, []);
    const square = updateDraft(draft, origin, { x: 150, y: 120 }, true);
    expect(square.width).toBe(50);
    expect(square.height).toBe(50);
  });

  it.each(["line", "arrow"] as const)(
    "%s: points relative to x, y; size = bounding box",
    (tool) => {
      const draft = startDraft(tool, origin, style, []);
      expect(updateDraft(draft, origin, { x: 40, y: 130 }, false)).toMatchObject({
        x: 40,
        y: 100,
        width: 60,
        height: 30,
        points: [
          [60, 0],
          [0, 30],
        ],
      });
    },
  );

  it.each(["line", "arrow"] as const)("Shift snaps a %s to 15 degrees", (tool) => {
    const draft = startDraft(tool, origin, style, []);
    const snapped = updateDraft(draft, origin, { x: 200, y: 107 }, true);
    expect(snapped.height).toBeCloseTo(0, 9);
    expect(snapped.width).toBeCloseTo(Math.hypot(100, 7), 9);
  });

  it("keeps the id, version and nonce of the draft", () => {
    const draft = startDraft("ellipse", origin, style, []);
    const next = updateDraft(draft, origin, { x: 300, y: 300 }, false);
    expect([next.id, next.version, next.versionNonce]).toEqual([
      draft.id,
      draft.version,
      draft.versionNonce,
    ]);
  });

  it("does not change the input draft", () => {
    const draft = startDraft("rectangle", origin, style, []);
    const snapshot = JSON.stringify(draft);
    updateDraft(draft, origin, { x: 300, y: 300 }, false);
    expect(JSON.stringify(draft)).toBe(snapshot);
  });
});

describe("finishDraft", () => {
  const drawn = (tool: (typeof DRAW_TOOLS)[number], to: { x: number; y: number }): CanvasElement =>
    updateDraft(startDraft(tool, origin, style, []), origin, to, false);

  it("returns the element when it is big enough", () => {
    const rect = drawn("rectangle", { x: 150, y: 140 });
    expect(finishDraft(rect, 1)).toBe(rect);
  });

  it("returns null for a shape under 3 px on screen (a click)", () => {
    expect(finishDraft(drawn("rectangle", { x: 102, y: 102 }), 1)).toBeNull();
    expect(finishDraft(drawn("line", { x: 101, y: 100 }), 1)).toBeNull();
  });

  it("measures the size on screen, so zoom matters", () => {
    const rect = drawn("rectangle", { x: 120, y: 120 }); // 20 scene units
    expect(finishDraft(rect, 0.1)).toBeNull(); // 2 px on screen
    expect(finishDraft(rect, 1)).toBe(rect);
  });
});

describe("freedraw", () => {
  type Freedraw = Extract<CanvasElement, { type: "freedraw" }>;
  const start = () => startDraft("freedraw", origin, style, []) as Freedraw;
  /** Drags through scene points (absolute) at a zoom. */
  const drag = (points: { x: number; y: number }[], scale = 1) =>
    points.reduce<CanvasElement>(
      (draft, point) => updateDraft(draft, origin, point, false, scale),
      start(),
    ) as Freedraw;

  it("starts with one point at the origin", () => {
    expect(start()).toMatchObject({ type: "freedraw", x: 100, y: 100, points: [[0, 0]] });
  });

  it("adds points relative to the origin and ignores Shift", () => {
    const draft = updateDraft(start(), origin, { x: 90, y: 120 }, true) as Freedraw;
    expect(draft.points).toEqual([
      [0, 0],
      [-10, 20],
    ]);
  });

  it.each([0.1, 1, 10])("at zoom %s skips points under 1.5 screen px", (scale) => {
    const step = 1.5 / scale;
    const draft = drag(
      [
        { x: 100 + step * 0.9, y: 100 }, // skipped
        { x: 100 + step, y: 100 }, // kept
        { x: 100 + step, y: 100 + step * 0.5 }, // skipped
      ],
      scale,
    );
    expect(draft.points).toHaveLength(2);
  });

  it("stops collecting at MAX_FREEDRAW_POINTS raw points", () => {
    const points = Array.from({ length: MAX_FREEDRAW_POINTS + 50 }, (_, i) => ({
      x: 100 + (i + 1) * 2,
      y: 100,
    }));
    expect(drag(points).points).toHaveLength(MAX_FREEDRAW_POINTS);
  });

  it("does not change the input draft", () => {
    const draft = start();
    const snapshot = JSON.stringify(draft);
    updateDraft(draft, origin, { x: 150, y: 150 }, false);
    expect(JSON.stringify(draft)).toBe(snapshot);
  });

  it("finishDraft simplifies and normalizes (box from the points, points relative to it)", () => {
    const draft = drag([
      { x: 90, y: 100 },
      { x: 80, y: 100 },
      { x: 70, y: 100 },
      { x: 70, y: 130 },
    ]);
    const done = finishDraft(draft, 1) as Freedraw;
    expect(done).toMatchObject({ id: draft.id, x: 70, y: 100, width: 30, height: 30 });
    expect(done.points).toEqual([
      [30, 0],
      [0, 0],
      [0, 30],
    ]);
    expect(canvasElementSchema.safeParse(done).success).toBe(true);
  });

  it.each([0.1, 1, 10])("at zoom %s the simplify tolerance is 1 screen px", (scale) => {
    const at = (sx: number, sy: number) => ({ x: 100 + sx / scale, y: 100 + sy / scale });
    const keep = finishDraft(drag([at(50, 1.2), at(100, 0)], scale), scale) as Freedraw;
    const drop = finishDraft(drag([at(50, 0.8), at(100, 0)], scale), scale) as Freedraw;
    expect(keep.points).toHaveLength(3);
    expect(drop.points).toHaveLength(2);
  });

  it("a click (no movement) draws no dot", () => {
    expect(finishDraft(start(), 1)).toBeNull();
  });

  it("a scribble under 3 px on screen is discarded", () => {
    expect(
      finishDraft(
        drag([
          { x: 102, y: 100 },
          { x: 102, y: 102 },
        ]),
        1,
      ),
    ).toBeNull();
    expect(finishDraft(drag([{ x: 120, y: 100 }], 0.1), 0.1)).toBeNull(); // 2 px at 10%
  });
});
