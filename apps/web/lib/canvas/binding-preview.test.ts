import { createElement, linearPointsInScene } from "@repo/common";
import type { CanvasElement, ElementOfType } from "@repo/common";
import { describe, expect, it } from "vitest";
import { movedByOffset, previewBoundArrows } from "./binding-preview";

const s = createElement({ type: "rectangle", id: "s", x: 0, y: 0, width: 100, height: 100 });
const t = createElement({ type: "rectangle", id: "t", x: 300, y: 0, width: 100, height: 100 });
const a = createElement({
  type: "arrow",
  id: "a",
  x: 100,
  y: 50,
  width: 200,
  height: 0,
  points: [
    [0, 0],
    [200, 0],
  ],
  startBinding: { elementId: "s", anchor: [1, 0.5] },
  endBinding: { elementId: "t", anchor: [0, 0.5] },
});
const scene = new Map<string, CanvasElement>([s, t, a].map((el) => [el.id, el]));

describe("movedByOffset", () => {
  it("the elements shifted by the not-yet-committed move offset", () => {
    expect(movedByOffset(scene, ["s", "missing"], { dx: 5, dy: 7 })).toEqual([
      { ...s, x: 5, y: 7 },
    ]);
  });
});

describe("previewBoundArrows (live preview during a drag or transform)", () => {
  it("bound arrows follow the previewed shapes; their other end stays", () => {
    const preview = previewBoundArrows(scene, [{ ...s, y: 40 }], ["a"]);
    const arrow = preview.get("a") as ElementOfType<"arrow">;
    const [start, end] = linearPointsInScene(arrow);
    expect(start).toEqual({ x: 100, y: 90 });
    expect(end).toEqual({ x: 300, y: 50 });
    expect(arrow.version).toBe(a.version);
  });

  it("is empty without bound arrows or when nothing moved", () => {
    expect(previewBoundArrows(scene, [{ ...s, y: 40 }], []).size).toBe(0);
    expect(previewBoundArrows(scene, [s], ["a"]).size).toBe(0);
  });

  it("never returns arrows that are previewed themselves (the Transformer owns those nodes)", () => {
    const shifted = { ...a, x: a.x + 3 };
    expect(previewBoundArrows(scene, [{ ...s, y: 40 }, shifted], ["other"]).size).toBe(0);
  });

  it("follows a previewed transform (resize)", () => {
    const preview = previewBoundArrows(scene, [{ ...t, x: 350 }], ["a"]);
    const [, end] = linearPointsInScene(preview.get("a") as ElementOfType<"arrow">);
    expect(end).toEqual({ x: 350, y: 50 });
  });
});
