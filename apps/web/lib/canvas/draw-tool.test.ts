import { canvasElementSchema, createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { DEFAULT_STYLE } from "../store/editor-store";
import { DRAW_TOOLS, finishDraft, isDrawTool, startDraft, updateDraft } from "./draw-tool";

const origin = { x: 100, y: 100 };
const style = { ...DEFAULT_STYLE, strokeColor: "#e03131", fillColor: "#ffc9c9", strokeWidth: 4 };

describe("isDrawTool", () => {
  it("is true only for the shape tools", () => {
    expect([...DRAW_TOOLS].sort()).toEqual(["arrow", "diamond", "ellipse", "line", "rectangle"]);
    expect(isDrawTool("rectangle")).toBe(true);
    expect(isDrawTool("selection")).toBe(false);
    expect(isDrawTool("hand")).toBe(false);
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

  it("gives arrows an end arrowhead and lines none", () => {
    const arrow = startDraft("arrow", origin, style, []);
    const line = startDraft("line", origin, style, []);
    expect(arrow).toMatchObject({ endArrowhead: "arrow" });
    expect(arrow).not.toHaveProperty("startArrowhead");
    expect(line).not.toHaveProperty("endArrowhead");
    expect(line).toMatchObject({
      points: [
        [0, 0],
        [0, 0],
      ],
    });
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
