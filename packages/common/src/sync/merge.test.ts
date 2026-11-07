import { describe, expect, it } from "vitest";
import type { CanvasElement } from "../elements/element.js";
import { mergeElements, shouldAccept } from "./merge.js";

function makeElement(overrides: Partial<CanvasElement> = {}): CanvasElement {
  return {
    id: "a",
    type: "rectangle",
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    angle: 0,
    strokeColor: "#000000",
    fillColor: "transparent",
    strokeWidth: 2,
    strokeStyle: "solid",
    opacity: 100,
    roundness: null,
    groupIds: [],
    zIndex: 1,
    locked: false,
    version: 1,
    versionNonce: 500,
    isDeleted: false,
    updatedAt: 0,
    ...overrides,
  } as CanvasElement;
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

/** Applies updates one message at a time, the way they arrive over the network. */
function applyInOrder(
  start: ReadonlyMap<string, CanvasElement>,
  updates: readonly CanvasElement[],
): Map<string, CanvasElement> {
  let elements = new Map(start);
  for (const update of updates) elements = mergeElements(elements, [update]).elements;
  return elements;
}

describe("shouldAccept", () => {
  it("accepts a higher version", () => {
    const local = makeElement({ version: 2 });
    expect(shouldAccept(local, makeElement({ version: 3 }))).toBe(true);
  });

  it("rejects a lower version, even with a lower nonce", () => {
    const local = makeElement({ version: 3, versionNonce: 500 });
    expect(shouldAccept(local, makeElement({ version: 2, versionNonce: 1 }))).toBe(false);
  });

  it("on equal version, accepts the lower versionNonce", () => {
    const local = makeElement({ version: 2, versionNonce: 500 });
    expect(shouldAccept(local, makeElement({ version: 2, versionNonce: 100 }))).toBe(true);
  });

  it("on equal version, rejects the higher versionNonce", () => {
    const local = makeElement({ version: 2, versionNonce: 100 });
    expect(shouldAccept(local, makeElement({ version: 2, versionNonce: 500 }))).toBe(false);
  });

  it("rejects an identical version and versionNonce", () => {
    const local = makeElement({ version: 2, versionNonce: 100 });
    expect(shouldAccept(local, makeElement({ version: 2, versionNonce: 100 }))).toBe(false);
  });

  it("accepts any element when there is no local element", () => {
    expect(shouldAccept(undefined, makeElement({ version: 1 }))).toBe(true);
  });

  describe("tombstones follow the same rules", () => {
    it("accepts a newer tombstone", () => {
      const local = makeElement({ version: 2 });
      expect(shouldAccept(local, makeElement({ version: 3, isDeleted: true }))).toBe(true);
    });

    it("rejects an older tombstone", () => {
      const local = makeElement({ version: 3 });
      expect(shouldAccept(local, makeElement({ version: 2, isDeleted: true }))).toBe(false);
    });

    it("breaks a tombstone tie with versionNonce", () => {
      const local = makeElement({ version: 2, versionNonce: 500 });
      const deleted = makeElement({ version: 2, versionNonce: 100, isDeleted: true });
      expect(shouldAccept(local, deleted)).toBe(true);
    });

    it("accepts a newer live element over a local tombstone (restore)", () => {
      const local = makeElement({ version: 3, isDeleted: true });
      expect(shouldAccept(local, makeElement({ version: 4 }))).toBe(true);
    });

    it("rejects an older live element over a local tombstone", () => {
      const local = makeElement({ version: 3, isDeleted: true });
      expect(shouldAccept(local, makeElement({ version: 2 }))).toBe(false);
    });

    it("accepts a tombstone for an unknown element", () => {
      expect(shouldAccept(undefined, makeElement({ isDeleted: true }))).toBe(true);
    });
  });
});

describe("mergeElements", () => {
  it("adds new elements and reports them as accepted", () => {
    const incoming = makeElement({ id: "new" });
    const result = mergeElements(new Map(), [incoming]);
    expect(result.elements.get("new")).toEqual(incoming);
    expect(result.accepted).toEqual([incoming]);
    expect(result.rejected).toEqual([]);
  });

  it("rejects stale updates and returns the local element that won", () => {
    const local = makeElement({ version: 5 });
    const stale = makeElement({ version: 4, x: 999 });
    const result = mergeElements(new Map([[local.id, local]]), [stale]);
    expect(result.elements.get("a")).toEqual(local);
    expect(result.accepted).toEqual([]);
    expect(result.rejected).toEqual([local]);
  });

  it("handles accepted and rejected elements in one batch", () => {
    const a = makeElement({ id: "a", version: 1 });
    const b = makeElement({ id: "b", version: 5 });
    const newerA = makeElement({ id: "a", version: 2 });
    const staleB = makeElement({ id: "b", version: 4 });
    const current = new Map([
      [a.id, a],
      [b.id, b],
    ]);
    const result = mergeElements(current, [newerA, staleB]);
    expect(result.accepted).toEqual([newerA]);
    expect(result.rejected).toEqual([b]);
    expect([...result.elements.values()]).toEqual([newerA, b]);
  });

  it("keeps tombstones in the map instead of removing them", () => {
    const local = makeElement({ version: 1 });
    const deleted = makeElement({ version: 2, isDeleted: true });
    const result = mergeElements(new Map([[local.id, local]]), [deleted]);
    expect(result.elements.get("a")).toEqual(deleted);
  });

  it("does not change the map it is given", () => {
    const local = makeElement({ version: 1 });
    const current = new Map([[local.id, local]]);
    mergeElements(current, [makeElement({ version: 2 })]);
    expect(current.get("a")).toBe(local);
    expect(current.size).toBe(1);
  });

  it("gives the same result for every order of 3 updates to one element", () => {
    const start = new Map([["a", makeElement({ version: 1 })]]);
    const updates = [
      makeElement({ version: 2, versionNonce: 300, x: 10 }),
      makeElement({ version: 2, versionNonce: 100, isDeleted: true }),
      makeElement({ version: 3, versionNonce: 900, x: 30 }),
    ];
    const orders = permutations(updates);
    expect(orders).toHaveLength(6);
    const results = orders.map((order) => applyInOrder(start, order));
    for (const result of results) expect(result).toEqual(results[0]);
    expect(results[0]?.get("a")).toEqual(updates[2]);
  });

  it("gives the same result for every order of 3 updates with equal versions", () => {
    const start = new Map([["a", makeElement({ version: 1 })]]);
    const updates = [
      makeElement({ version: 2, versionNonce: 300, x: 10 }),
      makeElement({ version: 2, versionNonce: 100, isDeleted: true }),
      makeElement({ version: 2, versionNonce: 200, x: 20 }),
    ];
    const results = permutations(updates).map((order) => applyInOrder(start, order));
    for (const result of results) expect(result).toEqual(results[0]);
    expect(results[0]?.get("a")).toEqual(updates[1]);
  });

  it("gives the same result for every order of 3 updates across 2 elements", () => {
    const updates = [
      makeElement({ id: "a", version: 1, versionNonce: 50 }),
      makeElement({ id: "b", version: 4, versionNonce: 10, isDeleted: true }),
      makeElement({ id: "a", version: 2, versionNonce: 70, y: 40 }),
    ];
    const results = permutations(updates).map((order) => applyInOrder(new Map(), order));
    for (const result of results) {
      expect(result.get("a")).toEqual(updates[2]);
      expect(result.get("b")).toEqual(updates[1]);
    }
  });
});
