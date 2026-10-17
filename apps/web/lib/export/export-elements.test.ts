import { createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { elementsToExport } from "./export-elements";

const rect = (id: string, zIndex: number, extra: Partial<CanvasElement> = {}) =>
  createElement({ type: "rectangle", id, zIndex, ...extra } as never) as CanvasElement;

const mapOf = (...elements: CanvasElement[]) => new Map(elements.map((el) => [el.id, el]));

describe("elementsToExport", () => {
  const scene = mapOf(
    rect("top", 3),
    rect("gone", 2, { isDeleted: true }),
    rect("low", 1, { groupIds: ["g"] }),
    rect("lockedMember", 4, { groupIds: ["g"], locked: true }),
    rect("other", 5),
  );

  it("all live elements in zIndex order, tombstones skipped", () => {
    const ids = elementsToExport(scene, new Set(["top"]), false).map((el) => el.id);
    expect(ids).toEqual(["low", "top", "lockedMember", "other"]);
  });

  it("selection only: the selection grown to whole groups, locked members included", () => {
    const ids = elementsToExport(scene, new Set(["low"]), true).map((el) => el.id);
    expect(ids).toEqual(["low", "lockedMember"]);
  });

  it("selection only with no selection is empty", () => {
    expect(elementsToExport(scene, new Set(), true)).toEqual([]);
  });
});
