import { createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { DEFAULT_STYLE } from "../store/editor-store";
import { ERASE_PREVIEW_OPACITY } from "@/shared/theme";
import {
  TEXT_LINE_HEIGHT,
  elementNodePropsEqual,
  groupProps,
  strokeProps,
  textProps,
  visibleInZOrder,
} from "./element-props";

describe("groupProps", () => {
  it("places the group at the box center with offset and rotation in degrees", () => {
    const el = createElement({
      type: "rectangle",
      x: 10,
      y: 20,
      width: 100,
      height: 50,
      angle: Math.PI / 2,
    });
    expect(groupProps(el)).toEqual({
      x: 60,
      y: 45,
      offsetX: 50,
      offsetY: 25,
      rotation: 90,
      opacity: 1,
      listening: true,
    });
  });

  it("maps opacity 0..100 to 0..1 and locked to listening false", () => {
    const el = createElement({ type: "ellipse", opacity: 35, locked: true });
    expect(groupProps(el)).toMatchObject({ opacity: 0.35, listening: false });
  });
});

describe("strokeProps", () => {
  it("maps stroke, width and fill", () => {
    const el = createElement({
      type: "rectangle",
      strokeColor: "#e03131",
      strokeWidth: 4,
      fillColor: "#ffc9c9",
    });
    expect(strokeProps(el)).toEqual({
      stroke: "#e03131",
      strokeWidth: 4,
      fill: "#ffc9c9",
      dash: undefined,
    });
  });

  it("maps dashed to [8, 6] and dotted to [2, 6]", () => {
    expect(strokeProps(createElement({ type: "line", strokeStyle: "dashed" })).dash).toEqual([
      8, 6,
    ]);
    expect(strokeProps(createElement({ type: "line", strokeStyle: "dotted" })).dash).toEqual([
      2, 6,
    ]);
    expect(strokeProps(createElement({ type: "line", strokeStyle: "solid" })).dash).toBeUndefined();
  });

  it("draws no fill for a transparent fill", () => {
    expect(
      strokeProps(createElement({ type: "rectangle", fillColor: "transparent" })).fill,
    ).toBeUndefined();
  });
});

describe("textProps", () => {
  it("uses the element font with the stroke color", () => {
    const el = createElement({
      type: "text",
      fontSize: 32,
      fontFamily: "Georgia",
      strokeColor: "#1971c2",
    });
    expect(textProps(el, "right")).toEqual({
      fontSize: 32,
      fontFamily: "Georgia",
      fill: "#1971c2",
      lineHeight: TEXT_LINE_HEIGHT,
      align: "right",
    });
  });

  it("falls back to the default font and the given alignment", () => {
    const el = createElement({ type: "rectangle" });
    expect(textProps(el, "center")).toMatchObject({
      fontSize: DEFAULT_STYLE.fontSize,
      fontFamily: DEFAULT_STYLE.fontFamily,
      align: "center",
    });
  });

  it("prefers the element's own textAlign", () => {
    expect(textProps(createElement({ type: "rectangle", textAlign: "left" }), "center").align).toBe(
      "left",
    );
  });
});

describe("visibleInZOrder", () => {
  it("skips tombstones and sorts by zIndex, then id", () => {
    const a = createElement({ type: "rectangle", id: "a", zIndex: 3 });
    const b = createElement({ type: "rectangle", id: "b", zIndex: 1 });
    const c = createElement({ type: "rectangle", id: "c", zIndex: 2, isDeleted: true });
    const d = createElement({ type: "rectangle", id: "d", zIndex: 1 });
    const map = new Map<string, CanvasElement>([a, b, c, d].map((el) => [el.id, el]));
    expect(visibleInZOrder(map).map((el) => el.id)).toEqual(["b", "d", "a"]);
  });
});

describe("elementNodePropsEqual", () => {
  const el = createElement({ type: "rectangle", version: 3, versionNonce: 10 });

  it("is equal when id, version and versionNonce match", () => {
    expect(elementNodePropsEqual({ element: el }, { element: { ...el } })).toBe(true);
  });

  it("is not equal when any of id, version or versionNonce differ", () => {
    expect(elementNodePropsEqual({ element: el }, { element: { ...el, id: "other" } })).toBe(false);
    expect(elementNodePropsEqual({ element: el }, { element: { ...el, version: 4 } })).toBe(false);
    // Same version from another client with a different nonce (merge tie-break).
    expect(elementNodePropsEqual({ element: el }, { element: { ...el, versionNonce: 11 } })).toBe(
      false,
    );
  });
});

describe("elementNodePropsEqual with a move offset", () => {
  const el = createElement({ type: "rectangle", version: 3, versionNonce: 10 });
  const at = (dx: number, dy: number) => ({ element: el, offset: { dx, dy } });

  it("re-renders when the move offset changes, not when it stays the same", () => {
    expect(elementNodePropsEqual(at(1, 2), at(1, 2))).toBe(true);
    expect(elementNodePropsEqual({ element: el }, { element: el, offset: undefined })).toBe(true);
    expect(elementNodePropsEqual(at(1, 2), at(1, 3))).toBe(false);
    expect(elementNodePropsEqual({ element: el }, at(1, 0))).toBe(false);
  });
});

describe("groupProps with a move offset", () => {
  it("shifts the group by the offset", () => {
    const el = createElement({ type: "rectangle", x: 10, y: 20, width: 100, height: 50 });
    expect(groupProps(el, { dx: 5, dy: -5 })).toMatchObject({ x: 65, y: 40 });
  });
});

describe("elementNodePropsEqual while its text is edited", () => {
  const el = createElement({ type: "rectangle", text: "hi", version: 3, versionNonce: 10 });

  it("re-renders when the text is hidden or shown again (the textarea replaces it)", () => {
    expect(
      elementNodePropsEqual({ element: el, hideText: true }, { element: el, hideText: true }),
    ).toBe(true);
    expect(elementNodePropsEqual({ element: el }, { element: el, hideText: false })).toBe(true);
    expect(elementNodePropsEqual({ element: el }, { element: el, hideText: true })).toBe(false);
    expect(elementNodePropsEqual({ element: el, hideText: true }, { element: el })).toBe(false);
  });
});

describe("eraser preview (faded)", () => {
  const el = createElement({ type: "rectangle", opacity: 80, version: 3, versionNonce: 10 });

  it("fades the group by ERASE_PREVIEW_OPACITY", () => {
    expect(groupProps(el, undefined, true).opacity).toBeCloseTo(0.8 * ERASE_PREVIEW_OPACITY, 9);
    expect(groupProps(el, undefined, false).opacity).toBe(0.8);
  });

  it("re-renders only when faded changes", () => {
    expect(elementNodePropsEqual({ element: el, faded: true }, { element: el, faded: true })).toBe(
      true,
    );
    expect(elementNodePropsEqual({ element: el }, { element: el, faded: false })).toBe(true);
    expect(elementNodePropsEqual({ element: el }, { element: el, faded: true })).toBe(false);
  });
});
