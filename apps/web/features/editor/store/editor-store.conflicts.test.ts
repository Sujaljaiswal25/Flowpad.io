import { createElement, linearPointsInScene } from "@repo/common";
import type { CanvasElement, ElementOfType } from "@repo/common";
import { describe, expect, it, vi } from "vitest";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { fakeMeasure } from "@/shared/test/fake-measure";
import { createEditorStore } from "./editor-store";

// Conflict handling (task 4.6, PRD COL-6, CLAUDE.md rule 18, LLD 8.9).

function fakeAdapter() {
  const sent: CanvasElement[][] = [];
  const adapter: SyncAdapter = {
    status: "saved",
    load: async () => [],
    sendElements: vi.fn((elements: CanvasElement[]) => {
      sent.push(elements);
    }),
    subscribeStatus: () => () => {},
    dispose: () => {},
  };
  return { adapter, sent };
}

function setup(initial: CanvasElement[] = []) {
  const { adapter, sent } = fakeAdapter();
  const store = createEditorStore(adapter, { measureText: fakeMeasure });
  store.getState().hydrate(initial);
  return { store, adapter, sent };
}

const rect = (props: Partial<CanvasElement> = {}) =>
  createElement({ type: "rectangle", id: "X", x: 0, y: 0, width: 100, height: 100, ...props });

describe("convergence findings (docs/convergence-findings.md)", () => {
  it("F1: a gesture's release bumps above the remote version it held back", () => {
    const x = rect();
    const a = setup([x]);
    const b = setup([x]);
    a.store.getState().beginMove(["X"]);
    b.store.getState().commit([{ ...x, x: 50 }]);
    const remote = b.store.getState().elements.get("X")!;
    expect(remote.version).toBe(2);
    a.store.getState().applyRemoteElements([remote]);
    a.store.getState().updateMove({ dx: 10, dy: 0 });
    a.store.getState().endMove();
    expect(a.store.getState().elements.get("X")).toMatchObject({ x: 10, version: 3 });
  });

  it("F2: a remote deletion wins over a local move and is never resurrected", () => {
    const x = rect();
    const { store, sent } = setup([x]);
    store.getState().beginMove(["X"]);
    const tombstone = { ...x, version: 2, isDeleted: true };
    store.getState().applyRemoteElements([tombstone]);
    store.getState().updateMove({ dx: 10, dy: 0 });
    store.getState().endMove();
    expect(store.getState().elements.get("X")).toBe(tombstone);
    expect(sent.flat().filter((el) => el.id === "X")).toEqual([]);
  });
});

type Store = ReturnType<typeof setup>["store"];

/** A remote copy of the stored element: someone else's commit (version + 1, low nonce). */
const remoteEdit = (store: Store, id: string, props: Partial<CanvasElement>): CanvasElement => {
  const stored = store.getState().elements.get(id)!;
  return { ...stored, ...props, version: stored.version + 1, versionNonce: 1 } as CanvasElement;
};
const remoteDelete = (store: Store, id: string) => remoteEdit(store, id, { isDeleted: true });
const sentIds = (sent: CanvasElement[][]) => sent.flat().map((el) => el.id);

const shapeAndArrow = () => {
  const shape = rect({ id: "S" });
  const arrow = createElement({
    type: "arrow",
    id: "A",
    x: 100,
    y: 50,
    width: 100,
    height: 0,
    points: [
      [0, 0],
      [100, 0],
    ],
    startBinding: { elementId: "S", anchor: [1, 0.5] },
  });
  return { shape, arrow };
};

describe("rule 1: held-back remote copies (CLAUDE.md rule 18)", () => {
  it("holds a remote edit back during a gesture without a store update", () => {
    const { store } = setup([rect()]);
    store.getState().beginMove(["X"]);
    let updates = 0;
    store.subscribe(() => updates++);
    store.getState().applyRemoteElements([remoteEdit(store, "X", { x: 50 })]);
    expect(updates).toBe(0);
    expect(store.getState().elements.get("X")?.x).toBe(0);
  });

  it("the release lands above the held version, also with no new delta since the last commit", () => {
    const { store } = setup([rect()]);
    store.getState().beginMove(["X"]);
    store.getState().updateMove({ dx: 10, dy: 0 }); // commits at once: v2
    const newer = { ...remoteEdit(store, "X", { x: 70 }), version: 9 };
    store.getState().applyRemoteElements([newer]);
    store.getState().endMove();
    expect(store.getState().elements.get("X")).toMatchObject({ x: 10, version: 10 });
  });

  it("keeps the merge winner among several held copies", () => {
    const { store } = setup([rect()]);
    store.getState().beginMove(["X"]);
    const high = { ...remoteEdit(store, "X", { x: 70 }), version: 5 };
    const low = { ...remoteEdit(store, "X", { x: 30 }), version: 3 };
    store.getState().applyRemoteElements([high]);
    store.getState().applyRemoteElements([low]);
    store.getState().cancelMove();
    expect(store.getState().elements.get("X")).toBe(high);
  });

  it("cancel applies the held copy through the merge (nothing committed)", () => {
    const { store, sent } = setup([rect()]);
    store.getState().beginMove(["X"]);
    const remote = remoteEdit(store, "X", { strokeColor: "#e03131" });
    store.getState().applyRemoteElements([remote]);
    store.getState().cancelMove();
    expect(store.getState().elements.get("X")).toBe(remote);
    expect(sent).toEqual([]);
    expect(store.getState().history.undoStack).toHaveLength(0);
  });

  it("cancel after my commits beat the held copy restores its content as a new version", () => {
    const { store } = setup([rect()]);
    store.getState().beginMove(["X"]);
    const remote = remoteEdit(store, "X", { strokeColor: "#e03131", y: 40 });
    store.getState().applyRemoteElements([remote]);
    store.getState().updateMove({ dx: 10, dy: 0 }); // commits v3, above the held v2
    store.getState().cancelMove();
    const x = store.getState().elements.get("X")!;
    expect(x).toMatchObject({ x: 0, y: 40, strokeColor: "#e03131" });
    expect(x.version).toBeGreaterThan(3);
    // No undo step: undoing it would overwrite the remote edit.
    expect(store.getState().history.undoStack).toHaveLength(0);
  });

  it("a no-op release (no movement) applies the held copy as given", () => {
    const { store, sent } = setup([rect()]);
    store.getState().beginMove(["X"]);
    const remote = remoteEdit(store, "X", { x: 50 });
    store.getState().applyRemoteElements([remote]);
    store.getState().endMove();
    expect(store.getState().elements.get("X")).toBe(remote);
    expect(sent).toEqual([]);
  });

  it("a bound arrow active only through its moving shape gets its held copy when not committed", () => {
    const { shape, arrow } = shapeAndArrow();
    const { store } = setup([shape, arrow]);
    store.getState().beginMove(["S"]);
    expect(store.getState().activeIds.has("A")).toBe(true);
    const remote = remoteEdit(store, "A", { strokeColor: "#e03131" });
    store.getState().applyRemoteElements([remote]);
    store.getState().endMove(); // no movement: nothing committed
    expect(store.getState().elements.get("A")).toBe(remote);
  });

  it("a bound arrow recomputed by the release commit lands above its held version", () => {
    const { shape, arrow } = shapeAndArrow();
    const { store } = setup([shape, arrow]);
    store.getState().beginMove(["S"]);
    const remote = { ...remoteEdit(store, "A", { strokeColor: "#e03131" }), version: 6 };
    store.getState().applyRemoteElements([remote]);
    store.getState().updateMove({ dx: 0, dy: 30 });
    store.getState().endMove();
    const moved = store.getState().elements.get("A")!;
    expect(moved.version).toBe(7);
    expect(linearPointsInScene(moved as ElementOfType<"arrow">)[0]).toEqual({ x: 100, y: 80 });
  });

  it("transform: the release bumps above the held copy; a cancel applies it", () => {
    const one = setup([rect()]);
    one.store.getState().beginTransform(["X"]);
    one.store.getState().applyRemoteElements([remoteEdit(one.store, "X", { x: 50 })]);
    one.store.getState().endTransform([{ ...rect(), width: 300 }]);
    expect(one.store.getState().elements.get("X")).toMatchObject({ width: 300, version: 3 });

    const two = setup([rect()]);
    two.store.getState().beginTransform(["X"]);
    const remote = remoteEdit(two.store, "X", { x: 50 });
    two.store.getState().applyRemoteElements([remote]);
    two.store.getState().cancelTransform();
    expect(two.store.getState().elements.get("X")).toBe(remote);
  });

  it("text edit: saving bumps above the held copy; closing unchanged applies it", () => {
    const one = setup([rect({ text: "hi" })]);
    one.store.getState().editText("X");
    one.store.getState().applyRemoteElements([remoteEdit(one.store, "X", { x: 50 })]);
    one.store.getState().updateTextEdit("hello");
    one.store.getState().endTextEdit();
    expect(one.store.getState().elements.get("X")).toMatchObject({ text: "hello", version: 3 });

    const two = setup([rect({ text: "hi" })]);
    two.store.getState().editText("X");
    const remote = remoteEdit(two.store, "X", { x: 50 });
    two.store.getState().applyRemoteElements([remote]);
    two.store.getState().endTextEdit();
    expect(two.store.getState().elements.get("X")).toBe(remote);
  });

  it("endpoint edit: a cancel applies the held copy", () => {
    const { arrow } = shapeAndArrow();
    const { store } = setup([{ ...arrow, startBinding: null }]);
    store.getState().beginPointEdit("A", 1);
    const remote = remoteEdit(store, "A", { strokeColor: "#e03131" });
    store.getState().applyRemoteElements([remote]);
    store.getState().cancelPointEdit();
    expect(store.getState().elements.get("A")).toBe(remote);
  });

  it("is cleared after the release commit: the next gesture bumps from the stored copy", () => {
    const { store } = setup([rect()]);
    store.getState().beginMove(["X"]);
    store.getState().applyRemoteElements([{ ...remoteEdit(store, "X", {}), version: 5 }]);
    store.getState().updateMove({ dx: 10, dy: 0 });
    store.getState().endMove();
    expect(store.getState().elements.get("X")!.version).toBe(6);
    store.getState().beginMove(["X"]);
    store.getState().updateMove({ dx: 20, dy: 0 });
    store.getState().endMove();
    expect(store.getState().elements.get("X")!.version).toBe(7);
  });

  it.each<[string, (store: Store) => void]>([
    ["replaceElements", (store) => store.getState().replaceElements([rect({ x: 5 })])],
    ["a downgrade to viewer", (store) => store.getState().setRole("VIEWER")],
    ["dispose", (store) => store.getState().dispose()],
  ])("is cleared on %s (the held copy is never applied later)", (_name, clear) => {
    const { store } = setup([rect()]);
    store.getState().setRole("EDITOR");
    store.getState().beginMove(["X"]);
    store.getState().applyRemoteElements([remoteEdit(store, "X", { x: 50 })]);
    clear(store);
    const before = store.getState().elements.get("X");
    store.getState().cancelMove();
    store.getState().setActiveIds(new Set());
    expect(store.getState().elements.get("X")).toBe(before);
    expect(before?.x).not.toBe(50);
  });
});

describe("rule 2: a remote deletion wins over a local gesture", () => {
  const gestures: [string, (store: Store) => void, (store: Store) => void][] = [
    [
      "move",
      (store) => {
        store.getState().beginMove(["X"]);
        store.getState().updateMove({ dx: 5, dy: 0 });
      },
      (store) => {
        store.getState().updateMove({ dx: 10, dy: 0 });
        store.getState().endMove();
      },
    ],
    [
      "transform",
      (store) => store.getState().beginTransform(["X"]),
      (store) => store.getState().endTransform([{ ...rect(), width: 300 }]),
    ],
    [
      "text edit",
      (store) => {
        store.getState().editText("X");
        store.getState().updateTextEdit("typed");
      },
      (store) => store.getState().endTextEdit(),
    ],
  ];

  it.each(gestures)(
    "%s: the tombstone applies at once and the release sends nothing for it",
    (_name, begin, release) => {
      const { store, sent } = setup([rect()]);
      begin(store);
      const sentBefore = sent.length;
      const tombstone = remoteDelete(store, "X");
      store.getState().applyRemoteElements([tombstone]);
      expect(store.getState().elements.get("X")).toBe(tombstone);
      expect(store.getState().activeIds.has("X")).toBe(false);
      release(store);
      expect(store.getState().elements.get("X")).toBe(tombstone);
      expect(sentIds(sent.slice(sentBefore))).not.toContain("X");
      expect(store.getState().notice?.text).toMatch(/deleted/);
      expect(store.getState().isBusy()).toBe(false);
    },
  );

  it("an endpoint edit ends too", () => {
    const { arrow } = shapeAndArrow();
    const { store, sent } = setup([{ ...arrow, startBinding: null }]);
    store.getState().beginPointEdit("A", 1);
    store.getState().updatePointEdit({ x: 300, y: 300 }, false);
    store.getState().applyRemoteElements([remoteDelete(store, "A")]);
    expect(store.getState().pointEdit).toBeNull();
    store.getState().endPointEdit();
    expect(sent).toEqual([]);
  });

  it("the text edit is discarded with a notice saying so", () => {
    const { store } = setup([rect({ text: "hi" })]);
    store.getState().editText("X");
    store.getState().updateTextEdit("typed");
    store.getState().applyRemoteElements([remoteDelete(store, "X")]);
    expect(store.getState().textEdit).toBeNull();
    expect(store.getState().notice?.text).toMatch(/discarded/);
  });

  it("a multi-element move lets go of the deleted ones only, with ONE notice per gesture", () => {
    const { store } = setup([rect({ id: "a" }), rect({ id: "b" }), rect({ id: "c" })]);
    store.getState().beginMove(["a", "b", "c"]);
    store.getState().applyRemoteElements([remoteDelete(store, "a")]);
    const first = store.getState().notice;
    store.getState().applyRemoteElements([remoteDelete(store, "b")]);
    expect(store.getState().notice).toBe(first);
    store.getState().updateMove({ dx: 10, dy: 0 });
    store.getState().endMove();
    expect(store.getState().elements.get("c")).toMatchObject({ x: 10, version: 2 });
    expect(store.getState().elements.get("a")?.isDeleted).toBe(true);
    expect(store.getState().elements.get("b")?.isDeleted).toBe(true);
    // The move's undo step is only about c.
    expect(
      store
        .getState()
        .history.undoStack.at(-1)
        ?.after.map((el) => el.id),
    ).toEqual(["c"]);
  });

  it("a new gesture gets a new notice", () => {
    const { store } = setup([rect({ id: "a" }), rect({ id: "b" })]);
    store.getState().beginMove(["a"]);
    store.getState().applyRemoteElements([remoteDelete(store, "a")]);
    const first = store.getState().notice;
    store.getState().beginMove(["b"]);
    store.getState().applyRemoteElements([remoteDelete(store, "b")]);
    expect(store.getState().notice).not.toBe(first);
  });

  it.each(["tombstone first", "arrow first"])(
    "the deleted shape's bound arrow leaves the gesture and gets the sender's unbound copy (%s)",
    (order) => {
      const { shape, arrow } = shapeAndArrow();
      const { store } = setup([shape, arrow]);
      store.getState().beginMove(["S"]);
      const tomb = remoteDelete(store, "S");
      const unbound = remoteEdit(store, "A", { startBinding: null });
      store
        .getState()
        .applyRemoteElements(order === "arrow first" ? [unbound, tomb] : [tomb, unbound]);
      expect(store.getState().elements.get("A")).toBe(unbound);
      expect(store.getState().activeIds.size).toBe(0);
      expect(store.getState().move).toBeNull();
    },
  );

  it("a stale tombstone (my gesture commits already beat it) does not end the gesture", () => {
    const { store } = setup([rect()]);
    store.getState().beginMove(["X"]);
    store.getState().updateMove({ dx: 10, dy: 0 }); // v2
    const stale = { ...rect(), version: 1, versionNonce: 2 ** 31 - 1, isDeleted: true };
    store.getState().applyRemoteElements([stale]);
    expect(store.getState().move).not.toBeNull();
  });

  it("eraser: a remotely deleted element leaves the drag and is never re-sent", () => {
    const { store, sent } = setup([rect()]);
    store.getState().selectTool("eraser");
    store.getState().beginErase({ x: 0, y: 50 });
    expect(store.getState().erase?.ids.has("X")).toBe(true);
    store.getState().applyRemoteElements([remoteDelete(store, "X")]);
    expect(store.getState().erase?.ids.has("X")).toBe(false);
    store.getState().endErase();
    expect(sent).toEqual([]);
  });
});

describe("rule 3: remote deletions leave the selection", () => {
  it("keeps the other selected elements", () => {
    const { store } = setup([rect({ id: "a" }), rect({ id: "b" })]);
    store.getState().setSelection(["a", "b"]);
    store.getState().applyRemoteElements([remoteDelete(store, "a")]);
    expect([...store.getState().selectedIds]).toEqual(["b"]);
  });

  it("also during a transform of the selection, which goes on for the rest", () => {
    const { store } = setup([rect({ id: "a" }), rect({ id: "b" })]);
    store.getState().setSelection(["a", "b"]);
    store.getState().beginTransform(["a", "b"]);
    store.getState().applyRemoteElements([remoteDelete(store, "a")]);
    expect([...store.getState().selectedIds]).toEqual(["b"]);
    expect(store.getState().transform?.ids).toEqual(["b"]);
    // The Konva nodes may still report the deleted one: it is never committed.
    store.getState().endTransform([rect({ id: "a", width: 1 }), rect({ id: "b", width: 300 })]);
    expect(store.getState().elements.get("a")?.isDeleted).toBe(true);
    expect(store.getState().elements.get("b")?.width).toBe(300);
  });
});

describe("rule 4: undo and redo skip elements someone else changed (lastLocal)", () => {
  const UNDO_NOTICE = "Some changes could not be undone because someone else changed them";

  it("A, B, undo B, undo A, redo A, redo B by one user: every step applies, no notice", () => {
    const { store } = setup([rect()]);
    store.getState().commit([{ ...rect(), x: 10 }], { history: true }); // A
    const afterA = store.getState().elements.get("X")!;
    store.getState().commit([{ ...afterA, strokeColor: "#e03131" }], { history: true }); // B
    const steps: [() => boolean, Partial<CanvasElement>][] = [
      [() => store.getState().undo(), { x: 10, strokeColor: rect().strokeColor }],
      [() => store.getState().undo(), { x: 0 }],
      [() => store.getState().redo(), { x: 10, strokeColor: rect().strokeColor }],
      [() => store.getState().redo(), { x: 10, strokeColor: "#e03131" }],
    ];
    for (const [step, expected] of steps) {
      expect(step()).toBe(true);
      expect(store.getState().elements.get("X")).toMatchObject(expected);
    }
    expect(store.getState().notice).toBeNull();
  });

  it("a remote edit between two undos: the second undo skips it, with the notice", () => {
    const { store } = setup([rect({ id: "a" }), rect({ id: "b" })]);
    store.getState().commit([{ ...rect({ id: "a" }), x: 10 }], { history: true });
    store.getState().commit([{ ...rect({ id: "b" }), x: 20 }], { history: true });
    expect(store.getState().undo()).toBe(true); // b back to 0
    expect(store.getState().notice).toBeNull();
    const theirs = remoteEdit(store, "a", { x: 99 });
    store.getState().applyRemoteElements([theirs]);
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().elements.get("a")).toBe(theirs);
    expect(store.getState().notice?.text).toBe(UNDO_NOTICE);
    expect(store.getState().history.undoStack).toHaveLength(0);
  });

  it("undoes the rest of a partly changed entry, with the notice", () => {
    const { store } = setup([rect({ id: "a" }), rect({ id: "b" })]);
    store.getState().commit(
      [
        { ...rect({ id: "a" }), x: 10 },
        { ...rect({ id: "b" }), x: 10 },
      ],
      { history: true },
    );
    store.getState().applyRemoteElements([remoteEdit(store, "b", { x: 50 })]);
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().elements.get("a")?.x).toBe(0);
    expect(store.getState().elements.get("b")?.x).toBe(50);
    expect(store.getState().notice?.text).toBe(UNDO_NOTICE);
  });

  it("redo skips the same way", () => {
    const { store } = setup([rect()]);
    store.getState().commit([{ ...rect(), x: 10 }], { history: true });
    store.getState().undo();
    store.getState().applyRemoteElements([remoteEdit(store, "X", { x: 70 })]);
    expect(store.getState().redo()).toBe(true);
    expect(store.getState().elements.get("X")?.x).toBe(70);
    expect(store.getState().notice?.text).toBe(
      "Some changes could not be redone because someone else changed them",
    );
    expect(store.getState().history.redoStack).toHaveLength(0);
  });

  it("an import counts as my commit (its undo applies)", () => {
    const { store } = setup();
    store.getState().importScene([rect({ id: "src" })], "add", { x: 0, y: 0 });
    expect(store.getState().undo()).toBe(true);
    expect([...store.getState().elements.values()].every((el) => el.isDeleted)).toBe(true);
    expect(store.getState().notice).toBeNull();
  });
});
