import { createElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { addOffset, replaceViewport } from "./import-scene";

const box = (x: number, y: number) =>
  createElement({ type: "rectangle", x, y, width: 100, height: 50, strokeWidth: 0 });

const size = { width: 800, height: 600 };

describe("addOffset", () => {
  it("moves the content's center to the center of the view", () => {
    // Content box 0..300 x 0..50, center (150, 25). View center at scale 2: (200, 150).
    const offset = addOffset([box(0, 0), box(200, 0)], { x: 0, y: 0, scale: 2 }, size);
    expect(offset).toEqual({ x: 50, y: 125 });
  });

  it("is zero for no content", () => {
    expect(addOffset([], { x: 0, y: 0, scale: 1 }, size)).toEqual({ x: 0, y: 0 });
  });
});

describe("replaceViewport", () => {
  it("keeps the viewport when any imported element is visible", () => {
    expect(replaceViewport([box(5000, 0), box(700, 500)], { x: 0, y: 0, scale: 1 }, size)).toBe(
      null,
    );
  });

  it("centers the content at the same zoom when none of it is visible", () => {
    const viewport = replaceViewport([box(5000, 1000)], { x: 0, y: 0, scale: 2 }, size);
    // Content center (5050, 1025) must land on the screen center (400, 300).
    expect(viewport).toEqual({ x: 400 - 5050 * 2, y: 300 - 1025 * 2, scale: 2 });
  });

  it("does nothing for no content", () => {
    expect(replaceViewport([], { x: 0, y: 0, scale: 1 }, size)).toBe(null);
  });
});
