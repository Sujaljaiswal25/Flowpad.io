import { CANVAS_LIST_LIMIT, type CanvasSummary, type Role } from "@repo/common";
import { describe, expect, it } from "vitest";
import {
  emptyStateFor,
  focusAfterRemoval,
  listIsCapped,
  visibleCanvases,
  type ListFilter,
} from "./canvas-filter";

const canvas = (id: string, title: string, role: Role, updatedAt: string): CanvasSummary => ({
  id,
  title,
  role,
  updatedAt,
  thumbnail: null,
});

const LIST = [
  canvas("a", "Roadmap 10", "OWNER", "2026-11-01T10:00:00.000Z"),
  canvas("b", "roadmap 2", "EDITOR", "2026-11-03T10:00:00.000Z"),
  canvas("c", "Ärger flow", "VIEWER", "2026-11-02T10:00:00.000Z"),
  canvas("d", "Budget", "OWNER", "2026-11-03T10:00:00.000Z"),
];

const filter = (patch: Partial<ListFilter> = {}): ListFilter => ({
  query: "",
  tab: "all",
  sort: "edited",
  ...patch,
});
const ids = (list: CanvasSummary[]) => list.map((c) => c.id);

describe("visibleCanvases", () => {
  it("sorts by last edited, newest first, ties by id", () => {
    expect(ids(visibleCanvases(LIST, filter()))).toEqual(["b", "d", "c", "a"]);
  });

  it("sorts by name A to Z, ignoring case and accents, numbers in numeric order", () => {
    expect(ids(visibleCanvases(LIST, filter({ sort: "name" })))).toEqual(["c", "d", "b", "a"]);
  });

  it("filters owned (OWNER) and shared (EDITOR, VIEWER)", () => {
    expect(ids(visibleCanvases(LIST, filter({ tab: "owned" })))).toEqual(["d", "a"]);
    expect(ids(visibleCanvases(LIST, filter({ tab: "shared" })))).toEqual(["b", "c"]);
  });

  it("matches the trimmed query anywhere in the title, ignoring case", () => {
    expect(ids(visibleCanvases(LIST, filter({ query: "  ROADMAP " })))).toEqual(["b", "a"]);
    expect(ids(visibleCanvases(LIST, filter({ query: "flow", tab: "owned" })))).toEqual([]);
    expect(ids(visibleCanvases(LIST, filter({ query: "   " })))).toHaveLength(4);
  });

  it("never changes the input array", () => {
    const copy = [...LIST];
    visibleCanvases(LIST, filter({ sort: "name" }));
    expect(LIST).toEqual(copy);
  });
});

describe("emptyStateFor", () => {
  it("is null when something is visible", () => {
    expect(emptyStateFor(LIST, filter())).toBeNull();
  });

  it("no canvases at all wins over every filter", () => {
    expect(emptyStateFor([], filter({ query: "x", tab: "shared" }))).toBe("none");
  });

  it("a search with no results says so, on any tab", () => {
    expect(emptyStateFor(LIST, filter({ query: "zzz" }))).toBe("no-results");
    expect(emptyStateFor(LIST, filter({ query: "zzz", tab: "shared" }))).toBe("no-results");
  });

  it("an empty tab without a query has its own state", () => {
    const owned = LIST.filter((c) => c.role === "OWNER");
    const shared = LIST.filter((c) => c.role !== "OWNER");
    expect(emptyStateFor(owned, filter({ tab: "shared" }))).toBe("no-shared");
    expect(emptyStateFor(shared, filter({ tab: "owned" }))).toBe("no-owned");
  });
});

describe("focusAfterRemoval", () => {
  it("moves to the next card, the previous one when it was last, else nothing", () => {
    expect(focusAfterRemoval(["a", "b", "c"], "b")).toBe("c");
    expect(focusAfterRemoval(["a", "b", "c"], "c")).toBe("b");
    expect(focusAfterRemoval(["a"], "a")).toBeNull();
  });

  it("is null when the removed card was not visible", () => {
    expect(focusAfterRemoval(["a", "b"], "x")).toBeNull();
  });
});

describe("listIsCapped", () => {
  it("is true only when the server returned exactly CANVAS_LIST_LIMIT canvases", () => {
    expect(listIsCapped(CANVAS_LIST_LIMIT)).toBe(true);
    expect(listIsCapped(CANVAS_LIST_LIMIT - 1)).toBe(false);
    expect(listIsCapped(0)).toBe(false);
  });
});
