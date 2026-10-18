import { describe, expect, it } from "vitest";
import type { CanvasElement } from "./element.js";
import { bumpElement, createElement } from "./element-factory.js";
import {
  MAX_HISTORY,
  emptyHistory,
  mergeEntries,
  pruneNoOps,
  pushEntry,
  redo,
  sameContent,
  undo,
} from "./history.js";
import type { HistoryEntry } from "./history.js";

const rect = (extra: Partial<CanvasElement> = {}) =>
  createElement({
    type: "rectangle",
    id: "a",
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    ...extra,
  } as never) as CanvasElement;
const mapOf = (...els: CanvasElement[]) => new Map(els.map((el) => [el.id, el]));
/** Content without sync metadata, for comparing states. */
const content = (el: CanvasElement | undefined) => {
  if (!el) return undefined;
  const { version: _v, versionNonce: _n, updatedAt: _u, ...rest } = el;
  void _v;
  void _n;
  void _u;
  return rest;
};

describe("sameContent", () => {
  it("ignores version, versionNonce and updatedAt", () => {
    const a = rect();
    expect(sameContent(a, bumpElement(a))).toBe(true);
  });

  it("compares every other field, points and nested objects by value", () => {
    const line = createElement({
      type: "line",
      id: "l",
      points: [
        [0, 0],
        [10, 5],
      ],
      width: 10,
      height: 5,
    });
    expect(
      sameContent(line, {
        ...line,
        points: [
          [0, 0],
          [10, 5],
        ],
      }),
    ).toBe(true);
    expect(
      sameContent(line, {
        ...line,
        points: [
          [0, 0],
          [10, 6],
        ],
      }),
    ).toBe(false);
    expect(sameContent(rect(), rect({ x: 1 }))).toBe(false);
    expect(sameContent(rect(), rect({ isDeleted: true }))).toBe(false);
    const arrow = createElement({
      type: "arrow",
      id: "r",
      startBinding: { elementId: "x", anchor: [0, 1] },
    });
    expect(sameContent(arrow, { ...arrow, startBinding: { elementId: "x", anchor: [0, 1] } })).toBe(
      true,
    );
    expect(sameContent(arrow, { ...arrow, startBinding: { elementId: "x", anchor: [1, 1] } })).toBe(
      false,
    );
  });

  it("treats a missing optional field differently from a set one", () => {
    expect(sameContent(rect(), rect({ text: "hi" }))).toBe(false);
  });
});

describe("pushEntry", () => {
  const entry = (x: number): HistoryEntry => ({
    before: [rect({ x })],
    after: [rect({ x: x + 1 })],
  });

  it("adds to the undo stack and clears the redo stack", () => {
    const h = { undoStack: [entry(1)], redoStack: [entry(2)] };
    const next = pushEntry(h, entry(3));
    expect(next.undoStack).toHaveLength(2);
    expect(next.redoStack).toEqual([]);
  });

  it(`keeps at most ${MAX_HISTORY} entries, dropping the oldest`, () => {
    expect(MAX_HISTORY).toBe(100);
    let h = emptyHistory();
    for (let i = 0; i < 105; i++) h = pushEntry(h, entry(i * 10));
    expect(h.undoStack).toHaveLength(100);
    expect(h.undoStack[0]?.before[0]?.x).toBe(50);
  });

  it("ignores entries that change nothing", () => {
    const a = rect();
    expect(pushEntry(emptyHistory(), { before: [a], after: [bumpElement(a)] })).toEqual(
      emptyHistory(),
    );
    expect(pushEntry(emptyHistory(), { before: [], after: [] })).toEqual(emptyHistory());
  });

  it("does not change its input", () => {
    const h = emptyHistory();
    pushEntry(h, entry(1));
    expect(h).toEqual(emptyHistory());
  });
});

describe("undo and redo", () => {
  it("undo of a change re-applies the before state as a new version", () => {
    const before = rect({ x: 0 });
    const after = bumpElement({ ...before, x: 50 });
    const h = pushEntry(emptyHistory(), { before: [before], after: [after] });
    const result = undo(h, mapOf(after));
    const [el] = result?.elements ?? [];
    expect(content(el)).toEqual(content(before));
    expect(el?.version).toBe(after.version + 1);
    expect(el?.versionNonce).not.toBe(after.versionNonce);
    expect(result?.history.undoStack).toHaveLength(0);
    expect(result?.history.redoStack).toHaveLength(1);
  });

  it("redo re-applies the after state as another new version", () => {
    const before = rect({ x: 0 });
    const after = bumpElement({ ...before, x: 50 });
    const h = pushEntry(emptyHistory(), { before: [before], after: [after] });
    const undone = undo(h, mapOf(after));
    const undoneEl = undone?.elements[0] as CanvasElement;
    const redone = redo(undone?.history ?? h, mapOf(undoneEl));
    const [el] = redone?.elements ?? [];
    expect(content(el)).toEqual(content(after));
    expect(el?.version).toBe(undoneEl.version + 1);
    expect(redone?.history.undoStack).toHaveLength(1);
    expect(redone?.history.redoStack).toHaveLength(0);
  });

  it("undo of a creation marks the element deleted; redo brings it back", () => {
    const created = rect({ id: "new" });
    const h = pushEntry(emptyHistory(), { before: [], after: [created] });
    const undone = undo(h, mapOf(created));
    const [deleted] = undone?.elements ?? [];
    expect(deleted).toMatchObject({ id: "new", isDeleted: true, version: created.version + 1 });
    const redone = redo(undone!.history, mapOf(deleted!));
    expect(redone?.elements[0]).toMatchObject({
      id: "new",
      isDeleted: false,
      version: created.version + 2,
    });
  });

  it("undo of a deletion brings the element back", () => {
    const live = rect();
    const tombstone = bumpElement({ ...live, isDeleted: true });
    const h = pushEntry(emptyHistory(), { before: [live], after: [tombstone] });
    const [restored] = undo(h, mapOf(tombstone))?.elements ?? [];
    expect(restored).toMatchObject({ isDeleted: false, version: tombstone.version + 1 });
  });

  it("never rewinds: a newer version from someone else gets an even newer version", () => {
    const before = rect({ x: 0 });
    const after = bumpElement({ ...before, x: 50 });
    const h = pushEntry(emptyHistory(), { before: [before], after: [after] });
    const theirs = { ...after, x: 99, version: 10 };
    const [el] = undo(h, mapOf(theirs))?.elements ?? [];
    expect(el?.version).toBe(11);
    expect(el?.x).toBe(0);
  });

  it("handles several elements in one entry", () => {
    const a = rect({ id: "a", x: 0 });
    const b = rect({ id: "b", x: 100 });
    const c = rect({ id: "c" }); // created
    const after = [bumpElement({ ...a, x: 10 }), bumpElement({ ...b, x: 110 }), c];
    const h = pushEntry(emptyHistory(), { before: [a, b], after });
    const result = undo(h, mapOf(...after));
    const byId = Object.fromEntries((result?.elements ?? []).map((el) => [el.id, el]));
    expect(byId.a?.x).toBe(0);
    expect(byId.b?.x).toBe(100);
    expect(byId.c?.isDeleted).toBe(true);
  });

  it("returns null when there is nothing to undo or redo", () => {
    expect(undo(emptyHistory(), new Map())).toBeNull();
    expect(redo(emptyHistory(), new Map())).toBeNull();
  });

  it("50 undo/redo round trips end with the same content and ever-growing versions", () => {
    const before = rect({ x: 0, strokeColor: "#000000" });
    const after = bumpElement({ ...before, x: 70, strokeColor: "#e03131" });
    let history = pushEntry(emptyHistory(), { before: [before], after: [after] });
    let current = after;
    let lastVersion = current.version;
    for (let i = 0; i < 50; i++) {
      const u = undo(history, mapOf(current))!;
      current = u.elements[0]!;
      expect(current.version).toBeGreaterThan(lastVersion);
      lastVersion = current.version;
      const r = redo(u.history, mapOf(current))!;
      current = r.elements[0]!;
      expect(current.version).toBeGreaterThan(lastVersion);
      lastVersion = current.version;
      history = r.history;
    }
    expect(content(current)).toEqual(content(after));
  });

  it("does not change its inputs", () => {
    const before = rect({ x: 0 });
    const after = bumpElement({ ...before, x: 50 });
    const h = pushEntry(emptyHistory(), { before: [before], after: [after] });
    const current = mapOf(after);
    const snapshot = JSON.stringify({ h, current: [...current] });
    undo(h, current);
    expect(JSON.stringify({ h, current: [...current] })).toBe(snapshot);
  });
});

describe("mergeEntries and pruneNoOps (history groups)", () => {
  it("keeps the first before and the latest after for each element", () => {
    const a0 = rect({ x: 0 });
    const a1 = bumpElement({ ...a0, x: 10 });
    const a2 = bumpElement({ ...a1, x: 20 });
    const merged = mergeEntries({ before: [a0], after: [a1] }, { before: [a1], after: [a2] });
    expect(merged.before).toEqual([a0]);
    expect(merged.after).toEqual([a2]);
  });

  it("adds elements first touched by the later entry", () => {
    const a = rect({ id: "a" });
    const b = rect({ id: "b" });
    const merged = mergeEntries(
      { before: [a], after: [{ ...a, x: 5 }] },
      { before: [b], after: [{ ...b, x: 9 }] },
    );
    expect(merged.before.map((el) => el.id).sort()).toEqual(["a", "b"]);
    expect(merged.after.map((el) => el.id).sort()).toEqual(["a", "b"]);
  });

  it("an element created inside the group stays a creation", () => {
    const created = rect({ id: "n", x: 0 });
    const moved = bumpElement({ ...created, x: 30 });
    const merged = mergeEntries(
      { before: [], after: [created] },
      { before: [created], after: [moved] },
    );
    expect(merged.before).toEqual([]);
    expect(merged.after).toEqual([moved]);
  });

  it("pruneNoOps drops elements back where they started, and empty entries", () => {
    const a = rect({ id: "a", x: 0 });
    const b = rect({ id: "b", x: 0 });
    const entry = {
      before: [a, b],
      after: [bumpElement(bumpElement({ ...a, x: 0 })), bumpElement({ ...b, x: 5 })],
    };
    const pruned = pruneNoOps(entry);
    expect(pruned?.before.map((el) => el.id)).toEqual(["b"]);
    expect(pruned?.after.map((el) => el.id)).toEqual(["b"]);
    expect(pruneNoOps({ before: [a], after: [bumpElement(a)] })).toBeNull();
  });

  it("pruneNoOps drops an element created and deleted inside the same group", () => {
    const created = rect({ id: "n" });
    expect(pruneNoOps({ before: [], after: [{ ...created, isDeleted: true }] })).toBeNull();
  });
});

describe("undo and redo after a collaborator's delete", () => {
  /** Someone else deletes the element: a newer tombstone arrives (e.g. a reconnect merge). */
  const remoteDelete = (el: CanvasElement) => ({ ...bumpElement(el), isDeleted: true });

  it("undo of my change does not bring back an element someone else deleted", () => {
    const before = rect();
    const after = bumpElement({ ...before, x: 50 });
    const history = pushEntry(emptyHistory(), { before: [before], after: [after] });
    const deleted = remoteDelete(after);
    const result = undo(history, mapOf(deleted));
    expect(result).not.toBeNull();
    expect(result?.elements).toEqual([]);
  });

  it("redo does not bring it back either", () => {
    const before = rect();
    const after = bumpElement({ ...before, x: 50 });
    const history = pushEntry(emptyHistory(), { before: [before], after: [after] });
    const undone = undo(history, mapOf(after))!;
    const restored = undone.elements[0]!;
    const result = redo(undone.history, mapOf(remoteDelete(restored)));
    expect(result?.elements).toEqual([]);
  });

  it("still undoes my own deletion, and my own creation", () => {
    const live = rect();
    const tomb = bumpElement({ ...live, isDeleted: true });
    const deletion = pushEntry(emptyHistory(), { before: [live], after: [tomb] });
    expect(undo(deletion, mapOf(tomb))?.elements[0]?.isDeleted).toBe(false);

    const created = rect({ id: "new" });
    const creation = pushEntry(emptyHistory(), { before: [], after: [created] });
    const undone = undo(creation, mapOf(created))!;
    expect(undone.elements[0]?.isDeleted).toBe(true);
    const redone = redo(undone.history, mapOf(undone.elements[0]!));
    expect(redone?.elements[0]?.isDeleted).toBe(false);
  });
});
