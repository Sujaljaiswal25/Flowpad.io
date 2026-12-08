import { createElement } from "@repo/common";
import type { CanvasElement, Role } from "@repo/common";
import { describe, expect, it, vi } from "vitest";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { fakeMeasure } from "@/shared/test/fake-measure";
import { READ_ONLY_HINT_INTERVAL_MS, canEditRole, createEditorStore } from "./editor-store";
import type { EditorActions, EditorStoreApi } from "./editor-store";
import { VIEWER_TOOLS } from "./tools";

// Viewers are read-only (PRD COL-2, task 4.4). The server refuses their edits too; this is
// the client side and its defense in depth.

const rectA = createElement({ type: "rectangle", id: "a", x: 0, y: 0, width: 100, height: 100 });
const rectB = createElement({ type: "rectangle", id: "b", x: 200, y: 0, width: 100, height: 100 });
const text = createElement({
  type: "text",
  id: "t",
  x: 400,
  y: 0,
  width: 40,
  height: 25,
  text: "abcd",
});
const arrow = createElement({
  type: "arrow",
  id: "ar",
  x: 0,
  y: 300,
  width: 100,
  height: 0,
  points: [
    [0, 0],
    [100, 0],
  ],
});

function setup(options: { now?: () => number } = {}) {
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
  const store = createEditorStore(adapter, {
    measureText: fakeMeasure,
    waitForLoad: true,
    ...options,
  });
  store.getState().hydrate([rectA, rectB, text, arrow]);
  return { store, sent };
}

type ActionName = keyof EditorActions;

/**
 * Every store action, classified. "edit": changes elements (or starts a gesture that would),
 * so it must do nothing for a viewer. "readOnly": never makes a local edit (selection,
 * viewport, presence, cancels, and the adapter's remote and server-wins updates).
 */
const CLASSIFICATION: Record<ActionName, "edit" | "readOnly"> = {
  commit: "edit",
  undo: "edit",
  redo: "edit",
  beginDraft: "edit",
  moveDraft: "edit",
  completeDraft: "edit",
  beginErase: "edit",
  eraseTo: "edit",
  endErase: "edit",
  beginMove: "edit",
  updateMove: "edit",
  endMove: "edit",
  cancelMove: "edit",
  deleteSelected: "edit",
  beginTransform: "edit",
  previewTransform: "edit",
  endTransform: "edit",
  beginPointEdit: "edit",
  updatePointEdit: "edit",
  endPointEdit: "edit",
  editText: "edit",
  createText: "edit",
  updateTextEdit: "edit",
  endTextEdit: "edit",
  applyStylePatch: "edit",
  pasteIntoScene: "edit",
  duplicateSelected: "edit",
  reorderSelected: "edit",
  groupSelected: "edit",
  ungroupSelected: "edit",
  importScene: "edit",
  insertGenerated: "edit",
  insertImages: "edit",
  beginHistoryGroup: "readOnly",
  endHistoryGroup: "readOnly",
  applyRemoteElements: "readOnly",
  hydrate: "readOnly",
  replaceElements: "readOnly",
  setRole: "readOnly",
  dispose: "readOnly",
  setCollaborators: "readOnly",
  updateRemoteCursors: "readOnly",
  clearRemoteCursors: "readOnly",
  sweepRemoteCursors: "readOnly",
  sendCursor: "readOnly",
  setLaserActive: "readOnly",
  setTool: "readOnly",
  selectTool: "readOnly",
  lockTool: "readOnly",
  toggleToolLock: "readOnly",
  resetTool: "readOnly",
  cancelDraft: "readOnly",
  cancelErase: "readOnly",
  selectOnly: "readOnly",
  toggleSelected: "readOnly",
  setSelection: "readOnly",
  clearSelection: "readOnly",
  setSelectionBox: "readOnly",
  cancelTransform: "readOnly",
  cancelPointEdit: "readOnly",
  setViewport: "readOnly",
  setViewSize: "readOnly",
  setSelectedIds: "readOnly",
  setDraft: "readOnly",
  setActiveIds: "readOnly",
  setCurrentStyle: "readOnly",
  copySelection: "readOnly",
  isBusy: "readOnly",
  noteReadOnly: "readOnly",
  canInsertImages: "readOnly",
  showNotice: "readOnly",
};

const at = (x: number, y: number) => ({ x, y });

/**
 * One viewer attempt per edit action. Preconditions a viewer cannot reach through the UI
 * (an open draft, eraser drag, transform or text edit) are forced with setState, so the
 * commit guard itself is tested too.
 */
const VIEWER_ATTEMPTS: Record<string, (store: EditorStoreApi) => unknown> = {
  commit: (s) => s.getState().commit([{ ...rectA, x: 999 }], { history: true }),
  undo: (s) => s.getState().undo(),
  redo: (s) => s.getState().redo(),
  beginDraft: (s) => {
    s.setState({ tool: "rectangle" });
    s.getState().beginDraft(at(10, 10));
  },
  moveDraft: (s) => s.getState().moveDraft(at(50, 50), false),
  completeDraft: (s) => {
    s.setState({
      draft: createElement({ type: "rectangle", id: "d", width: 80, height: 80 }),
      draftOrigin: at(0, 0),
    });
    s.getState().completeDraft();
  },
  beginErase: (s) => {
    s.setState({ tool: "eraser" });
    s.getState().beginErase(at(50, 0));
  },
  eraseTo: (s) => s.getState().eraseTo(at(250, 0)),
  endErase: (s) => {
    s.setState({ erase: { ids: new Set(["a"]), last: at(0, 0) } });
    s.getState().endErase();
  },
  beginMove: (s) => s.getState().beginMove(["a"]),
  updateMove: (s) => s.getState().updateMove({ dx: 10, dy: 10 }),
  endMove: (s) => s.getState().endMove(),
  cancelMove: (s) => s.getState().cancelMove(),
  deleteSelected: (s) => s.getState().deleteSelected(),
  beginTransform: (s) => s.getState().beginTransform(["a"]),
  previewTransform: (s) => s.getState().previewTransform([{ ...rectA, width: 300 }]),
  endTransform: (s) => {
    s.setState({ transform: { ids: ["a"], originals: [rectA], boundArrowIds: [], preview: null } });
    s.getState().endTransform([{ ...rectA, width: 300 }]);
  },
  beginPointEdit: (s) => s.getState().beginPointEdit("ar", 1),
  updatePointEdit: (s) => s.getState().updatePointEdit(at(200, 200), false),
  endPointEdit: (s) => s.getState().endPointEdit(),
  editText: (s) => s.getState().editText("t"),
  createText: (s) => s.getState().createText(at(600, 600)),
  updateTextEdit: (s) => s.getState().updateTextEdit("typed"),
  endTextEdit: (s) => {
    s.setState({ textEdit: { id: "t", isNew: false, element: text, text: "changed" } });
    s.getState().endTextEdit();
  },
  applyStylePatch: (s) => s.getState().applyStylePatch({ strokeColor: "#e03131" }),
  pasteIntoScene: (s) => s.getState().pasteIntoScene([rectA], at(10, 10)),
  duplicateSelected: (s) => s.getState().duplicateSelected(),
  reorderSelected: (s) => s.getState().reorderSelected("back"),
  groupSelected: (s) => s.getState().groupSelected(),
  ungroupSelected: (s) => s.getState().ungroupSelected(),
  importScene: (s) => {
    expect(s.getState().importScene([rectA], "replace", at(0, 0))).toBe("readOnly");
    expect(s.getState().importScene([rectA], "add", at(0, 0))).toBe("readOnly");
  },
  insertGenerated: (s) => {
    s.getState().setViewSize({ width: 800, height: 600 });
    expect(s.getState().insertGenerated([rectA, rectB]).status).toBe("readOnly");
  },
  insertImages: (s) => {
    s.getState().setViewSize({ width: 800, height: 600 });
    expect(s.getState().canInsertImages()).toEqual({ status: "readOnly" });
    const image = { src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==", width: 10, height: 10 };
    expect(s.getState().insertImages([image]).status).toBe("readOnly");
  },
};

/** A store with undo AND redo steps, a two-element selection, then downgraded to VIEWER. */
function viewerStore() {
  const { store, sent } = setup();
  store.getState().commit([{ ...rectA, x: 5 }], { history: true });
  store.getState().commit([{ ...rectB, x: 205 }], { history: true });
  store.getState().undo();
  store.getState().setSelection(["a", "b"]);
  store.getState().setRole("VIEWER");
  sent.length = 0;
  return { store, sent };
}

describe("store actions are all classified", () => {
  it("every action is either an edit or read-only, and every edit has a viewer test", () => {
    const { store } = setup();
    const actions = Object.entries(store.getState())
      .filter(([, value]) => typeof value === "function")
      .map(([name]) => name)
      .sort();
    expect(actions).toEqual(Object.keys(CLASSIFICATION).sort());
    const edits = Object.entries(CLASSIFICATION)
      .filter(([, kind]) => kind === "edit")
      .map(([name]) => name)
      .sort();
    expect(Object.keys(VIEWER_ATTEMPTS).sort()).toEqual(edits);
  });
});

describe("a viewer cannot change elements", () => {
  it.each(Object.keys(VIEWER_ATTEMPTS))("%s does nothing", (name) => {
    const { store, sent } = viewerStore();
    const before = store.getState();
    VIEWER_ATTEMPTS[name]?.(store);
    const after = store.getState();
    expect(after.elements).toBe(before.elements);
    expect(sent).toEqual([]);
    expect(after.localCommits).toBe(before.localCommits);
    expect(after.history).toBe(before.history);
    expect(after.currentStyle).toBe(before.currentStyle);
    expect(after.draft).toBeNull();
    expect(after.move).toBeNull();
    expect(after.transform).toBeNull();
    expect(after.pointEdit).toBeNull();
    expect(after.textEdit).toBeNull();
    expect(after.erase).toBeNull();
    expect(after.historyGroup).toBeNull();
    expect(after.activeIds.size).toBe(0);
  });

  it("commit is a no-op: returns without changing anything or sending", () => {
    const { store, sent } = viewerStore();
    const before = store.getState();
    store.getState().commit([{ ...rectA, x: 1 }, createElement({ type: "ellipse" })]);
    expect(store.getState()).toBe(before);
    expect(sent).toEqual([]);
  });

  it("the same actions still work for an editor and for a guest (role null)", () => {
    for (const role of ["EDITOR", "OWNER", null] as const) {
      const { store, sent } = setup();
      store.getState().setRole(role);
      store.getState().setSelection(["a"]);
      expect(store.getState().duplicateSelected()).toBe(true);
      expect(sent).toHaveLength(1);
    }
  });

  it("a viewer's double-click on text opens no editor", () => {
    const { store } = viewerStore();
    expect(store.getState().editText("t")).toBe(false);
    expect(store.getState().textEdit).toBeNull();
  });

  it("can still select, copy, pan and zoom", () => {
    const { store } = viewerStore();
    store.getState().selectOnly("a");
    expect([...store.getState().selectedIds]).toEqual(["a"]);
    expect(
      store
        .getState()
        .copySelection()
        .map((el) => el.id),
    ).toEqual(["a"]);
    store.getState().setViewport({ x: 10, y: 20, scale: 2 });
    expect(store.getState().viewport).toEqual({ x: 10, y: 20, scale: 2 });
    store.getState().setViewSize({ width: 800, height: 600 });
    expect(store.getState().viewSize).toEqual({ width: 800, height: 600 });
  });
});

describe("role and canEdit", () => {
  it("are set together and never disagree", () => {
    const { store } = setup();
    const seen: [Role | null, boolean][] = [];
    store.subscribe((state) => seen.push([state.role, state.canEdit]));
    expect(store.getState().canEdit).toBe(true); // A guest (role null) can edit.
    for (const role of ["VIEWER", "EDITOR", "VIEWER", "OWNER", null, "VIEWER"] as const) {
      store.getState().setRole(role);
    }
    store.getState().selectOnly("a");
    expect(seen.length).toBeGreaterThan(0);
    for (const [role, canEdit] of seen) expect(canEdit).toBe(canEditRole(role));
  });

  it("canEditRole: OWNER, EDITOR and guests (null) edit; VIEWER does not", () => {
    expect(canEditRole("OWNER")).toBe(true);
    expect(canEditRole("EDITOR")).toBe(true);
    expect(canEditRole(null)).toBe(true);
    expect(canEditRole("VIEWER")).toBe(false);
  });

  it("nothing is editable before the first load, whatever the role", () => {
    const sendElements = vi.fn();
    const store = createEditorStore(
      {
        status: "saved",
        load: async () => [],
        sendElements,
        subscribeStatus: () => () => {},
        dispose: () => {},
      },
      { measureText: fakeMeasure, waitForLoad: true },
    );
    store.getState().setRole("OWNER");
    store.getState().commit([rectA]);
    expect(store.getState().elements.size).toBe(0);
    expect(sendElements).not.toHaveBeenCalled();
  });
});

describe("viewer tools", () => {
  it("only select, hand and laser can be picked; the others are ignored", () => {
    const { store } = viewerStore();
    expect(VIEWER_TOOLS).toEqual(["selection", "hand", "laser"]);
    store.getState().selectTool("rectangle");
    expect(store.getState().tool).toBe("selection");
    store.getState().lockTool("eraser");
    expect(store.getState().tool).toBe("selection");
    store.getState().setTool("text");
    expect(store.getState().tool).toBe("selection");
    store.getState().selectTool("hand");
    expect(store.getState().tool).toBe("hand");
    store.getState().selectTool("laser");
    expect(store.getState().tool).toBe("laser");
  });

  it("a downgrade to VIEWER keeps the laser pointer (it changes nothing)", () => {
    const { store } = setup();
    store.getState().selectTool("laser");
    store.getState().setRole("VIEWER");
    expect(store.getState().tool).toBe("laser");
  });

  it("an upgrade to EDITOR brings the draw tools back", () => {
    const { store, sent } = viewerStore();
    store.getState().setRole("EDITOR");
    store.getState().selectTool("rectangle");
    expect(store.getState().tool).toBe("rectangle");
    store.getState().beginDraft(at(0, 0));
    store.getState().moveDraft(at(80, 80), false);
    store.getState().completeDraft();
    expect(sent).toHaveLength(1);
  });
});

describe("downgrade to VIEWER cancels the gesture in progress", () => {
  const downgrade = (store: EditorStoreApi) => store.getState().setRole("VIEWER");

  function editor() {
    const { store, sent } = setup();
    store.getState().setRole("EDITOR");
    return { store, sent };
  }

  function expectIdle(store: EditorStoreApi) {
    const s = store.getState();
    expect(s.draft).toBeNull();
    expect(s.draftOrigin).toBeNull();
    expect(s.move).toBeNull();
    expect(s.transform).toBeNull();
    expect(s.pointEdit).toBeNull();
    expect(s.textEdit).toBeNull();
    expect(s.erase).toBeNull();
    expect(s.historyGroup).toBeNull();
    expect(s.activeIds.size).toBe(0);
    expect(s.isBusy()).toBe(false);
  }

  it("a draft: dropped, and the draw tool goes back to select (unlocked)", () => {
    const { store, sent } = editor();
    store.getState().lockTool("rectangle");
    store.getState().beginDraft(at(0, 0));
    store.getState().moveDraft(at(50, 50), false);
    expect(downgrade(store)).toEqual({ discardedText: false });
    store.getState().completeDraft();
    expectIdle(store);
    expect(store.getState().tool).toBe("selection");
    expect(store.getState().toolLocked).toBe(false);
    expect(sent).toEqual([]);
  });

  it("a move (also Alt-duplicate): dropped without committing the rest", () => {
    vi.useFakeTimers();
    try {
      for (const duplicate of [false, true]) {
        const { store, sent } = editor();
        store.getState().setSelection(["a"]);
        store.getState().beginMove(["a"], { duplicate });
        store.getState().updateMove({ dx: 30, dy: 0 }); // Commits at once (throttle).
        store.getState().updateMove({ dx: 60, dy: 0 }); // Waits for the throttle.
        const sentBefore = sent.length;
        downgrade(store);
        vi.advanceTimersByTime(500);
        store.getState().endMove();
        store.getState().cancelMove();
        expectIdle(store);
        expect(sent).toHaveLength(sentBefore);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("a transform and an endpoint edit: dropped", () => {
    const { store, sent } = editor();
    store.getState().beginTransform(["a"]);
    downgrade(store);
    store.getState().endTransform([{ ...rectA, width: 400 }]);
    expectIdle(store);
    store.getState().setRole("EDITOR");
    store.getState().beginPointEdit("ar", 1);
    store.getState().updatePointEdit(at(300, 300), false);
    downgrade(store);
    store.getState().endPointEdit();
    expectIdle(store);
    expect(sent).toEqual([]);
  });

  it("an eraser drag: dropped, nothing erased, the eraser tool goes back to select", () => {
    const { store, sent } = editor();
    store.getState().selectTool("eraser");
    store.getState().beginErase(at(0, 50)); // On the outline (transparent fill).
    expect(store.getState().erase?.ids.has("a")).toBe(true);
    downgrade(store);
    store.getState().endErase();
    expectIdle(store);
    expect(store.getState().tool).toBe("selection");
    expect(store.getState().elements.get("a")?.isDeleted).toBe(false);
    expect(sent).toEqual([]);
  });

  it("a text edit (new or existing): discarded, and reported for the notice", () => {
    const { store, sent } = editor();
    store.getState().editText("t");
    store.getState().updateTextEdit("not saved");
    expect(downgrade(store)).toEqual({ discardedText: true });
    store.getState().endTextEdit();
    expectIdle(store);
    expect(store.getState().elements.get("t")).toBe(text);

    store.getState().setRole("EDITOR");
    store.getState().selectTool("text");
    store.getState().createText(at(700, 700));
    store.getState().updateTextEdit("new");
    expect(downgrade(store)).toEqual({ discardedText: true });
    expectIdle(store);
    expect(store.getState().elements.size).toBe(4);
    expect(sent).toEqual([]);
  });

  it("an open history group (opacity slider): closed without recording", () => {
    const { store } = editor();
    store.getState().beginHistoryGroup();
    downgrade(store);
    expectIdle(store);
  });

  it("an unchanged role or an upgrade cancels nothing", () => {
    const { store } = editor();
    store.getState().selectTool("rectangle");
    store.getState().beginDraft(at(0, 0));
    expect(store.getState().setRole("EDITOR")).toEqual({ discardedText: false });
    store.getState().setRole("OWNER");
    expect(store.getState().draft).not.toBeNull();
  });
});

describe("remote changes for a viewer", () => {
  it("a remote deletion clears it from the selection; remote edits still apply", () => {
    const { store } = viewerStore();
    store.getState().setSelection(["a", "b"]);
    store.getState().applyRemoteElements([
      { ...rectA, isDeleted: true, version: rectA.version + 5 },
      { ...rectB, x: 1234, version: rectB.version + 5 },
    ]);
    expect([...store.getState().selectedIds]).toEqual(["b"]);
    expect(store.getState().elements.get("b")?.x).toBe(1234);
  });
});

describe("noteReadOnly (the View only hint)", () => {
  it("bumps readOnlyHints at most once every few seconds", () => {
    let now = 1000;
    const { store } = setup({ now: () => now });
    store.getState().noteReadOnly();
    store.getState().noteReadOnly();
    expect(store.getState().readOnlyHints).toBe(1);
    now += READ_ONLY_HINT_INTERVAL_MS - 1;
    store.getState().noteReadOnly();
    expect(store.getState().readOnlyHints).toBe(1);
    now += 1;
    store.getState().noteReadOnly();
    expect(store.getState().readOnlyHints).toBe(2);
  });
});
