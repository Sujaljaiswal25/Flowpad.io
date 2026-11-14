import { createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { canGroup, canUngroup } from "./selection-actions";

const rect = (id: string, extra: Partial<CanvasElement> = {}): CanvasElement =>
  ({
    ...createElement({ type: "rectangle", x: 0, y: 0, width: 10, height: 10 }),
    id,
    ...extra,
  }) as CanvasElement;

const scene = (...elements: CanvasElement[]) => new Map(elements.map((el) => [el.id, el]));

describe("canGroup", () => {
  it("needs two or more live selected elements", () => {
    const elements = scene(rect("a"), rect("b"));
    expect(canGroup(new Set(), elements)).toBe(false);
    expect(canGroup(new Set(["a"]), elements)).toBe(false);
    expect(canGroup(new Set(["a", "b"]), elements)).toBe(true);
  });

  it("ignores deleted, locked and unknown ids", () => {
    const elements = scene(rect("a"), rect("b", { isDeleted: true }), rect("c", { locked: true }));
    expect(canGroup(new Set(["a", "b"]), elements)).toBe(false);
    expect(canGroup(new Set(["a", "c"]), elements)).toBe(false);
    expect(canGroup(new Set(["a", "zz"]), elements)).toBe(false);
  });

  it("counts the whole group of a selected member (like the store)", () => {
    const elements = scene(rect("a", { groupIds: ["g"] }), rect("b", { groupIds: ["g"] }));
    expect(canGroup(new Set(["a"]), elements)).toBe(true);
  });
});

describe("canUngroup", () => {
  it("is true when a selected live element is in a group", () => {
    const elements = scene(
      rect("a", { groupIds: ["g"] }),
      rect("b", { groupIds: ["g"] }),
      rect("c"),
    );
    expect(canUngroup(new Set(["a"]), elements)).toBe(true);
    expect(canUngroup(new Set(["c"]), elements)).toBe(false);
    expect(canUngroup(new Set(), elements)).toBe(false);
  });

  it("ignores deleted and locked grouped elements", () => {
    const elements = scene(
      rect("a", { groupIds: ["g"], isDeleted: true }),
      rect("b", { groupIds: ["h"], locked: true }),
      rect("c"),
    );
    expect(canUngroup(new Set(["a", "b", "c"]), elements)).toBe(false);
  });
});
