import { describe, expect, it } from "vitest";
import type { CanvasElement } from "../elements/element.js";
import { createElement } from "../elements/element-factory.js";
import { bringForward, bringToFront, sendBackward, sendToBack } from "./z-order.js";

const el = (id: string, zIndex: number, extra: Partial<CanvasElement> = {}) =>
  createElement({ type: "rectangle", id, zIndex, ...extra } as never) as CanvasElement;

/** Applies changes and returns the ids bottom to top. */
function order(all: CanvasElement[], changed: CanvasElement[]): string[] {
  const byId = new Map(all.map((e) => [e.id, e]));
  for (const c of changed) byId.set(c.id, c);
  return [...byId.values()]
    .filter((e) => !e.isDeleted)
    .sort((a, b) => a.zIndex - b.zIndex || (a.id < b.id ? -1 : 1))
    .map((e) => e.id);
}

const scene = () => [el("a", 1), el("b", 2), el("c", 3), el("d", 4), el("e", 5)];

describe("bringToFront and sendToBack", () => {
  it("moves the selection to the top, keeping its order; only moved elements change", () => {
    const all = scene();
    const changed = bringToFront(all, new Set(["b", "a"]));
    expect(changed.map((e) => e.id).sort()).toEqual(["a", "b"]);
    expect(order(all, changed)).toEqual(["c", "d", "e", "a", "b"]);
  });

  it("moves the selection to the bottom", () => {
    const all = scene();
    const changed = sendToBack(all, new Set(["d", "e"]));
    expect(order(all, changed)).toEqual(["d", "e", "a", "b", "c"]);
  });

  it("changes nothing when already at the front or back", () => {
    expect(bringToFront(scene(), new Set(["d", "e"]))).toEqual([]);
    expect(sendToBack(scene(), new Set(["a"]))).toEqual([]);
  });
});

describe("bringForward and sendBackward (as a block)", () => {
  it("forward: the block jumps above the next unselected element, using a value between neighbours", () => {
    const all = scene();
    const changed = bringForward(all, new Set(["b"]));
    expect(changed.map((e) => e.id)).toEqual(["b"]);
    expect(order(all, changed)).toEqual(["a", "c", "b", "d", "e"]);
    expect(changed[0]?.zIndex).toBeGreaterThan(3);
    expect(changed[0]?.zIndex).toBeLessThan(4);
  });

  it("forward with a non-contiguous selection moves it as one block, keeping its order", () => {
    const all = scene();
    const changed = bringForward(all, new Set(["a", "c"]));
    expect(order(all, changed)).toEqual(["b", "d", "a", "c", "e"]);
  });

  it("backward: the block drops below the next unselected element", () => {
    const all = scene();
    expect(order(all, sendBackward(all, new Set(["d"])))).toEqual(["a", "b", "d", "c", "e"]);
    expect(order(all, sendBackward(all, new Set(["c", "e"])))).toEqual(["a", "c", "e", "b", "d"]);
  });

  it("changes nothing at the top or bottom", () => {
    expect(bringForward(scene(), new Set(["e"]))).toEqual([]);
    expect(sendBackward(scene(), new Set(["a"]))).toEqual([]);
  });

  it("ignores tombstones and unknown ids", () => {
    const all = [el("a", 1), el("gone", 2, { isDeleted: true }), el("b", 3)];
    expect(order(all, bringForward(all, new Set(["a", "nope"])))).toEqual(["b", "a"]);
  });
});

describe("groups stay together", () => {
  it("moving one member of a group moves the whole group", () => {
    const all = [
      el("a", 1, { groupIds: ["g"] }),
      el("x", 2),
      el("b", 3, { groupIds: ["g"] }),
      el("y", 4),
    ];
    expect(order(all, bringToFront(all, new Set(["a"])))).toEqual(["x", "y", "a", "b"]);
  });

  it("forward never lands between the members of another group", () => {
    const all = [
      el("s", 1),
      el("g1", 2, { groupIds: ["g"] }),
      el("g2", 3, { groupIds: ["g"] }),
      el("t", 4),
    ];
    expect(order(all, bringForward(all, new Set(["s"])))).toEqual(["g1", "g2", "s", "t"]);
  });

  it("backward never lands between the members of another group", () => {
    const all = [
      el("t", 1),
      el("g1", 2, { groupIds: ["g"] }),
      el("g2", 3, { groupIds: ["g"] }),
      el("s", 4),
    ];
    expect(order(all, sendBackward(all, new Set(["s"])))).toEqual(["t", "s", "g1", "g2"]);
  });
});

describe("precision fallback", () => {
  it("many moves between the same neighbours stay correct (renumbering when gaps get too small)", () => {
    let all = [el("a", 1), el("b", 2), el("c", 3)];
    const apply = (changed: CanvasElement[]) => {
      const byId = new Map(all.map((e) => [e.id, e]));
      for (const c of changed) byId.set(c.id, c);
      all = [...byId.values()];
    };
    // Alternately sending c and b backward halves the gap just above "a" every time.
    let smallestGap = Infinity;
    for (let i = 0; i < 200; i++) {
      apply(sendBackward(all, new Set(["c"])));
      expect(order(all, [])).toEqual(["a", "c", "b"]);
      apply(sendBackward(all, new Set(["b"])));
      expect(order(all, [])).toEqual(["a", "b", "c"]);
      const sorted = all.map((e) => e.zIndex).sort((x, y) => x - y);
      smallestGap = Math.min(smallestGap, (sorted[1] ?? 0) - (sorted[0] ?? 0));
    }
    // Without renumbering the gap would reach 2^-200 (or collapse to 0).
    expect(smallestGap).toBeGreaterThan(0);
    const zs = all.map((e) => e.zIndex);
    expect(new Set(zs).size).toBe(3);
    expect(zs.every(Number.isFinite)).toBe(true);
  });
});
