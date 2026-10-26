import { describe, expect, it } from "vitest";
import { canvasElementSchema } from "../elements/element.js";
import type { CanvasElement } from "../elements/element.js";
import { createElement } from "../elements/element-factory.js";
import { pasteElements } from "./paste.js";

const rect = (id: string, extra: Partial<CanvasElement> = {}) =>
  createElement({
    type: "rectangle",
    id,
    x: 10,
    y: 20,
    version: 7,
    zIndex: 3,
    ...extra,
  } as never) as CanvasElement;

describe("pasteElements", () => {
  const offset = { x: 10, y: 10 };

  it("gives new ids, version 1 and new nonces, and moves by the offset", () => {
    const source = rect("a");
    const [pasted] = pasteElements([source], offset, []);
    expect(pasted?.id).not.toBe("a");
    expect(pasted).toMatchObject({ x: 20, y: 30, version: 1, isDeleted: false });
    expect(pasted?.versionNonce).not.toBe(source.versionNonce);
    expect(canvasElementSchema.safeParse(pasted).success).toBe(true);
  });

  it("maps group ids consistently: one old group becomes one new group", () => {
    const pasted = pasteElements(
      [rect("a", { groupIds: ["inner", "outer"] }), rect("b", { groupIds: ["outer"] }), rect("c")],
      offset,
      [],
    );
    const [a, b, c] = pasted;
    expect(a?.groupIds).toHaveLength(2);
    expect(a?.groupIds[1]).toBe(b?.groupIds[0]);
    expect(a?.groupIds).not.toContain("outer");
    expect(a?.groupIds).not.toContain("inner");
    expect(c?.groupIds).toEqual([]);
    expect(new Set(a?.groupIds).size).toBe(2);
  });

  it("two pastes of the same group get different new group ids", () => {
    const first = pasteElements([rect("a", { groupIds: ["g"] })], offset, []);
    const second = pasteElements([rect("a", { groupIds: ["g"] })], offset, []);
    expect(first[0]?.groupIds[0]).not.toBe(second[0]?.groupIds[0]);
  });

  it("puts the pasted elements on top, keeping their relative order", () => {
    const existing = [rect("e1", { zIndex: 5 }), rect("e2", { zIndex: 9.5 })];
    const pasted = pasteElements(
      [rect("top", { zIndex: 4 }), rect("bottom", { zIndex: 1 })],
      offset,
      existing,
    );
    const byZ = [...pasted].sort((p, q) => p.zIndex - q.zIndex);
    expect(byZ.every((el) => el.zIndex > 9.5)).toBe(true);
    // "bottom" (z 1) stays below "top" (z 4).
    expect(pasted.find((el) => el.zIndex === byZ[0]?.zIndex)?.x).toBe(20);
    expect(byZ[0]?.zIndex).toBeLessThan(byZ[1]?.zIndex ?? 0);
    const [p0, p1] = pasted;
    expect((p0?.zIndex ?? 0) > (p1?.zIndex ?? 0)).toBe(true);
  });

  it("remaps arrow bindings to pasted elements and drops the others", () => {
    const box = rect("box");
    const arrow = createElement({
      type: "arrow",
      id: "arr",
      startBinding: { elementId: "box", anchor: [1, 0.5] },
      endBinding: { elementId: "not-copied", anchor: [0, 0.5] },
      points: [
        [0, 0],
        [10, 0],
      ],
      width: 10,
    });
    const [pastedBox, pastedArrow] = pasteElements([box, arrow], offset, []);
    expect(pastedArrow?.type === "arrow" && pastedArrow.startBinding).toEqual({
      elementId: pastedBox?.id,
      anchor: [1, 0.5],
    });
    expect(pastedArrow?.type === "arrow" && pastedArrow.endBinding).toBeNull();
  });

  it("skips tombstones and does not change its input", () => {
    const live = rect("a");
    const snapshot = JSON.stringify(live);
    const pasted = pasteElements([live, rect("gone", { isDeleted: true })], offset, []);
    expect(pasted).toHaveLength(1);
    expect(JSON.stringify(live)).toBe(snapshot);
  });

  it("returns nothing for nothing", () => {
    expect(pasteElements([], offset, [])).toEqual([]);
  });
});
