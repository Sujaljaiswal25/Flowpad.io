import { screenToScene } from "@repo/common";
import type { Viewport } from "@repo/common";
import { describe, expect, it } from "vitest";
import { GRID_SIZE, gridBackground, gridSpacing } from "./grid";
import { toContainerPoint } from "./pointer";
import { isPanKey, shortcutTool } from "./shortcuts";
import type { KeyInput } from "./shortcuts";
import { wheelToViewport } from "./wheel";
import type { WheelInput } from "./wheel";

const identity: Viewport = { x: 0, y: 0, scale: 1 };

describe("toContainerPoint", () => {
  it("subtracts the container's position on the page", () => {
    const rect = { left: 150, top: 100 };
    expect(toContainerPoint({ clientX: 150, clientY: 100 }, rect)).toEqual({ x: 0, y: 0 });
    expect(toContainerPoint({ clientX: 400, clientY: 350 }, rect)).toEqual({ x: 250, y: 250 });
  });
});

describe("wheelToViewport", () => {
  const wheel = (input: Partial<WheelInput>): WheelInput => ({
    deltaX: 0,
    deltaY: 0,
    deltaMode: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...input,
  });
  const pointer = { x: 300, y: 200 };

  it("pans with a plain wheel", () => {
    expect(wheelToViewport(identity, wheel({ deltaX: 10, deltaY: 40 }), pointer)).toEqual({
      x: -10,
      y: -40,
      scale: 1,
    });
  });

  it("pans horizontally with Shift + vertical wheel", () => {
    expect(wheelToViewport(identity, wheel({ deltaY: 40, shiftKey: true }), pointer)).toEqual({
      x: -40,
      y: 0,
      scale: 1,
    });
  });

  it("converts line and page deltas to pixels", () => {
    expect(wheelToViewport(identity, wheel({ deltaY: 3, deltaMode: 1 }), pointer).y).toBe(-48);
    expect(wheelToViewport(identity, wheel({ deltaY: 1, deltaMode: 2 }), pointer).y).toBe(-800);
  });

  it.each(["ctrlKey", "metaKey"] as const)("zooms with %s around the pointer", (key) => {
    const zoomIn = wheelToViewport(identity, wheel({ deltaY: -100, [key]: true }), pointer);
    const zoomOut = wheelToViewport(identity, wheel({ deltaY: 100, [key]: true }), pointer);
    expect(zoomIn.scale).toBeGreaterThan(1);
    expect(zoomOut.scale).toBeLessThan(1);
    const before = screenToScene(pointer, identity);
    const after = screenToScene(pointer, zoomIn);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it("caps a large zoom delta so one notch is a moderate step", () => {
    const huge = wheelToViewport(identity, wheel({ deltaY: -5000, ctrlKey: true }), pointer);
    const notch = wheelToViewport(identity, wheel({ deltaY: -100, ctrlKey: true }), pointer);
    expect(huge.scale).toBe(notch.scale);
    expect(notch.scale).toBeCloseTo(Math.exp(0.2), 9);
  });

  it("zooms gently for small trackpad pinch deltas", () => {
    const pinch = wheelToViewport(identity, wheel({ deltaY: -4, ctrlKey: true }), pointer);
    expect(pinch.scale).toBeGreaterThan(1);
    expect(pinch.scale).toBeLessThan(1.01);
  });

  it("respects the zoom limits", () => {
    const max = { x: 0, y: 0, scale: 10 };
    expect(wheelToViewport(max, wheel({ deltaY: -100, ctrlKey: true }), pointer).scale).toBe(10);
  });
});

describe("grid", () => {
  it("scales the grid spacing with the zoom", () => {
    expect(gridSpacing(1)).toBe(GRID_SIZE);
    expect(gridSpacing(2)).toBe(GRID_SIZE * 2);
    expect(gridSpacing(0.5)).toBe(GRID_SIZE * 0.5);
  });

  it("doubles the spacing when dots would be closer than 8 px", () => {
    expect(gridSpacing(0.3)).toBe(12); // 6 px -> 12 px
    expect(gridSpacing(0.1)).toBe(8); // 2 px -> 4 -> 8
  });

  it("moves the dots with the viewport", () => {
    expect(gridBackground({ x: 35, y: -12, scale: 1.5 })).toEqual({
      backgroundSize: "30px 30px",
      backgroundPosition: "35px -12px",
    });
  });
});

describe("shortcuts", () => {
  const key = (input: Partial<KeyInput>): KeyInput => ({
    key: "",
    code: "",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...input,
  });

  it("maps H to the hand tool and V to the selection tool", () => {
    expect(shortcutTool(key({ key: "h" }))).toBe("hand");
    expect(shortcutTool(key({ key: "H" }))).toBe("hand");
    expect(shortcutTool(key({ key: "v" }))).toBe("selection");
  });

  it.each(["ctrlKey", "metaKey", "altKey"] as const)("ignores keys with %s (e.g. paste)", (mod) => {
    expect(shortcutTool(key({ key: "v", [mod]: true }))).toBeNull();
    expect(shortcutTool(key({ key: "h", [mod]: true }))).toBeNull();
  });

  it("ignores other keys", () => {
    expect(shortcutTool(key({ key: "x" }))).toBeNull();
  });

  it("treats a plain Space as the pan key", () => {
    expect(isPanKey(key({ key: " ", code: "Space" }))).toBe(true);
    expect(isPanKey(key({ key: " ", code: "Space", ctrlKey: true }))).toBe(false);
    expect(isPanKey(key({ key: "h", code: "KeyH" }))).toBe(false);
  });
});
