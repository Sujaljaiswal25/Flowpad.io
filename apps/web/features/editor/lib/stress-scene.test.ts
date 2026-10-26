import {
  canvasElementSchema,
  createElement,
  getElementBounds,
  recomputeBoundArrows,
} from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { fakeMeasure } from "@/shared/test/fake-measure";
import { STRESS_LAYOUTS, generateStressScene } from "./stress-scene";

const origin = { x: 500, y: -200 };
const scene = (layout: keyof typeof STRESS_LAYOUTS, existing: CanvasElement[] = []) =>
  generateStressScene({ layout, origin, measure: fakeMeasure, existing });

describe("generateStressScene", () => {
  it.each(["spread", "dense"] as const)("%s: 1,000 schema-valid elements", (layout) => {
    const elements = scene(layout);
    expect(elements).toHaveLength(1000);
    expect(new Set(elements.map((el) => el.id)).size).toBe(1000);
    for (const el of elements) expect(canvasElementSchema.safeParse(el).success).toBe(true);
  });

  it("mixes every rendered type, some rotated, some with text", () => {
    const elements = scene("spread");
    const types = new Set(elements.map((el) => el.type));
    for (const type of ["rectangle", "ellipse", "diamond", "line", "arrow", "text", "freedraw"]) {
      expect(types.has(type as CanvasElement["type"])).toBe(true);
    }
    expect(elements.some((el) => el.angle !== 0)).toBe(true);
    expect(elements.some((el) => el.type !== "text" && "text" in el && el.text)).toBe(true);
  });

  it.each(["spread", "dense"] as const)("%s: stays inside its area from the origin", (layout) => {
    const { width, height } = STRESS_LAYOUTS[layout];
    for (const el of scene(layout)) {
      const b = getElementBounds(el);
      expect(b.minX).toBeGreaterThanOrEqual(origin.x - 1);
      expect(b.minY).toBeGreaterThanOrEqual(origin.y - 1);
      expect(b.maxX).toBeLessThanOrEqual(origin.x + width + 1);
      expect(b.maxY).toBeLessThanOrEqual(origin.y + height + 1);
    }
  });

  it("dense puts a few hundred elements in one 1400 x 900 screen at 100%", () => {
    const screen = { minX: origin.x, minY: origin.y, maxX: origin.x + 1400, maxY: origin.y + 900 };
    const visible = scene("dense").filter((el) => {
      const b = getElementBounds(el);
      return (
        b.maxX >= screen.minX &&
        b.minX <= screen.maxX &&
        b.maxY >= screen.minY &&
        b.minY <= screen.maxY
      );
    });
    expect(visible.length).toBeGreaterThan(150);
    expect(visible.length).toBeLessThan(600);
  });

  it("bound arrows point at shapes in the scene and already sit on their anchors", () => {
    const elements = scene("dense");
    const byId = new Map(elements.map((el) => [el.id, el]));
    const bound = elements.filter((el) => el.type === "arrow" && el.startBinding && el.endBinding);
    expect(bound.length).toBeGreaterThan(50);
    for (const arrow of bound) {
      if (arrow.type !== "arrow") continue;
      expect(byId.has(arrow.startBinding?.elementId ?? "")).toBe(true);
      expect(byId.has(arrow.endBinding?.elementId ?? "")).toBe(true);
    }
    // Recomputing changes nothing: the endpoints are already on the anchors.
    expect(recomputeBoundArrows(byId, byId.keys())).toEqual([]);
  });

  it("is deterministic for a seed (same layout, new ids)", () => {
    const shape = (els: CanvasElement[]) =>
      els.map((el) => [el.type, el.x, el.y, el.width, el.angle]);
    const a = scene("spread");
    const b = scene("spread");
    expect(shape(a)).toEqual(shape(b));
    expect(a[0]?.id).not.toBe(b[0]?.id);
  });

  it("stacks above existing elements in order", () => {
    const existing = [createElement({ type: "rectangle", zIndex: 41 })];
    const zs = scene("dense", existing).map((el) => el.zIndex);
    expect(zs[0]).toBe(42);
    expect(zs.every((z, i) => i === 0 || z > (zs[i - 1] as number))).toBe(true);
  });
});
