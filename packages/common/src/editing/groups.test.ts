import { describe, expect, it } from "vitest";
import type { CanvasElement } from "../elements/element.js";
import { createElement } from "../elements/element-factory.js";
import { expandToGroups, groupElements, outermostGroupId, ungroupElements } from "./groups.js";

const rect = (id: string, extra: Partial<CanvasElement> = {}) =>
  createElement({ type: "rectangle", id, ...extra } as never) as CanvasElement;
const mapOf = (...els: CanvasElement[]) => new Map(els.map((el) => [el.id, el]));

describe("groupElements", () => {
  it("adds one new outermost group id to every element", () => {
    const changed = groupElements([rect("a"), rect("b", { groupIds: ["inner"] })], "g1");
    expect(changed.map((el) => el.groupIds)).toEqual([["g1"], ["inner", "g1"]]);
  });

  it("needs at least two live elements", () => {
    expect(groupElements([rect("a")], "g")).toEqual([]);
    expect(groupElements([rect("a"), rect("b", { isDeleted: true })], "g")).toEqual([]);
  });

  it("never creates duplicate group ids", () => {
    const changed = groupElements([rect("a", { groupIds: ["g"] }), rect("b")], "g");
    expect(changed.map((el) => el.id)).toEqual(["b"]);
    expect(changed[0]?.groupIds).toEqual(["g"]);
  });

  it("generates a group id when none is given, and does not change its input", () => {
    const a = rect("a");
    const changed = groupElements([a, rect("b")]);
    expect(changed[0]?.groupIds[0]).toMatch(/^[\w-]{10,}$/);
    expect(changed[0]?.groupIds).toEqual(changed[1]?.groupIds);
    expect(a.groupIds).toEqual([]);
  });
});

describe("ungroupElements", () => {
  it("removes the outermost group id only", () => {
    const changed = ungroupElements([
      rect("a", { groupIds: ["inner", "outer"] }),
      rect("b", { groupIds: ["outer"] }),
    ]);
    expect(changed.map((el) => el.groupIds)).toEqual([["inner"], []]);
  });

  it("returns only elements that were in a group", () => {
    expect(ungroupElements([rect("a"), rect("b", { groupIds: ["g"] })]).map((el) => el.id)).toEqual(
      ["b"],
    );
  });
});

describe("outermostGroupId", () => {
  it("is the last group id, or undefined", () => {
    expect(outermostGroupId(rect("a", { groupIds: ["inner", "outer"] }))).toBe("outer");
    expect(outermostGroupId(rect("a"))).toBeUndefined();
  });
});

describe("expandToGroups", () => {
  const a = rect("a", { groupIds: ["g"] });
  const b = rect("b", { groupIds: ["g"] });
  const c = rect("c", { groupIds: ["inner", "g"] });
  const d = rect("d");
  const all = mapOf(a, b, c, d);

  it("adds every member of the clicked element's outermost group", () => {
    expect([...expandToGroups(["a"], all)].sort()).toEqual(["a", "b", "c"]);
    expect([...expandToGroups(["c"], all)].sort()).toEqual(["a", "b", "c"]);
  });

  it("leaves ungrouped elements as they are", () => {
    expect([...expandToGroups(["d"], all)]).toEqual(["d"]);
  });

  it("includes locked members with includeLocked (export), never deleted ones", () => {
    const locked = rect("l", { groupIds: ["g"], locked: true });
    const deleted = rect("x", { groupIds: ["g"], isDeleted: true });
    const withHidden = mapOf(a, b, locked, deleted);
    const ids = expandToGroups(["a"], withHidden, { includeLocked: true });
    expect([...ids].sort()).toEqual(["a", "b", "l"]);
  });

  it("never includes locked or deleted members", () => {
    const locked = rect("l", { groupIds: ["g"], locked: true });
    const deleted = rect("x", { groupIds: ["g"], isDeleted: true });
    const withHidden = mapOf(a, b, locked, deleted);
    expect([...expandToGroups(["a"], withHidden)].sort()).toEqual(["a", "b"]);
    expect([...expandToGroups(["l", "x"], withHidden)]).toEqual([]);
  });
});
