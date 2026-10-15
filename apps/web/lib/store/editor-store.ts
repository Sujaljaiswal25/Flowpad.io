import {
  DEFAULT_FONT_SIZE,
  applyStyle,
  bumpElement,
  linearPointsInScene,
  moveLinearPoint,
  snapAngle,
  validStylePatch,
} from "@repo/common";
import type { StylePatch } from "@repo/common";
import type { Bounds, CanvasElement, Point, Viewport } from "@repo/common";
import { createStore } from "zustand/vanilla";
import { finishDraft, isDrawTool, startDraft, updateDraft } from "../canvas/draw-tool";
import type { MoveOffset } from "../canvas/element-props";
import { FONT_FAMILIES } from "../canvas/style-options";
import { createThrottle } from "../canvas/throttle";
import type { Throttle } from "../canvas/throttle";
import type { SyncAdapter } from "../sync/sync-adapter";
import { DEFAULT_TOOL } from "./tools";
import type { Tool } from "./tools";

// Editor state (LLD 7.2). Element data is the single source of truth; Konva nodes are
// derived from it. Every element change goes through commit().

/** Style applied to newly drawn elements. */
export interface CurrentStyle {
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  strokeStyle: "solid" | "dashed" | "dotted";
  opacity: number;
  roundness: number | null;
  fontSize: number;
  fontFamily: string;
  textAlign: "left" | "center" | "right";
}

const DEFAULT_FONT_FAMILY = FONT_FAMILIES[0]?.value ?? "system-ui, sans-serif";

export const DEFAULT_STYLE: CurrentStyle = {
  strokeColor: "#1e1e1e",
  fillColor: "transparent",
  strokeWidth: 2,
  strokeStyle: "solid",
  opacity: 100,
  roundness: null,
  fontSize: DEFAULT_FONT_SIZE,
  fontFamily: DEFAULT_FONT_FAMILY,
  textAlign: "left",
};

/** Commit interval while moving, so collaborators see live movement (LLD 8.5 item 4). */
export const MOVE_COMMIT_INTERVAL_MS = 50;

/** An in-progress move of the selection. Local only; never sent to the adapter. */
export interface MoveState {
  ids: string[];
  /** Positions at beginMove. Committed positions are always start + total distance. */
  start: Map<string, Point>;
  /** Copies of the elements at beginMove, for the undo entry (TODO(history)). */
  originals: CanvasElement[];
  /** Total distance from the start (scene units). */
  delta: MoveOffset;
  /** The part of delta already committed. */
  committed: MoveOffset;
  /** Whether any position was committed yet (cancel must then commit a revert). */
  committedAny: boolean;
}

/** The not-yet-committed part of a move; the scene layer draws moving elements shifted by it. */
export function moveOffset(state: Pick<EditorState, "move">): MoveOffset | null {
  const { move } = state;
  if (!move) return null;
  return { dx: move.delta.dx - move.committed.dx, dy: move.delta.dy - move.committed.dy };
}

/** An in-progress Transformer resize or rotate. */
export interface TransformState {
  ids: string[];
  /** Copies of the elements at transformstart, for the undo entry (TODO(history)). */
  originals: CanvasElement[];
}

type LinearElement = Extract<CanvasElement, { type: "line" | "arrow" }>;

/** An in-progress drag of a line or arrow endpoint handle. */
export interface PointEditState {
  id: string;
  index: number;
  /** The element at the start of the drag (also the undo "before"). */
  original: LinearElement;
  /** What is drawn in the interaction layer while dragging. */
  preview: LinearElement;
}

export interface EditorState {
  /** All elements by id, tombstones included. Elements are never removed on delete. */
  elements: Map<string, CanvasElement>;
  selectedIds: Set<string>;
  tool: Tool;
  /** A locked tool stays active after drawing instead of returning to select. */
  toolLocked: boolean;
  viewport: Viewport;
  /** The element being drawn, not committed yet. Rendered in the interaction layer. */
  draft: CanvasElement | null;
  /** Scene point where the current draft started. */
  draftOrigin: Point | null;
  /** Elements being dragged or edited locally; they ignore remote updates until released. */
  activeIds: Set<string>;
  currentStyle: CurrentStyle;
  /** The box being dragged by the select tool (scene), drawn in the interaction layer. */
  selectionBox: Bounds | null;
  move: MoveState | null;
  transform: TransformState | null;
  pointEdit: PointEditState | null;
}

export interface EditorActions {
  /**
   * The only way to change elements. Elements already in the store are bumped relative to
   * the stored version; new elements are stored as given (version 1 from createElement).
   * Writes the store, then hands the stored versions to the sync adapter.
   */
  commit(changed: readonly CanvasElement[]): void;
  /** Replaces the scene with loaded elements. Does not bump or send them. */
  hydrate(elements: readonly CanvasElement[]): void;
  setTool(tool: Tool): void;
  /** Toolbar click or shortcut: select the tool and clear the lock. */
  selectTool(tool: Tool): void;
  /** Toolbar double-click: select the tool and lock it. */
  lockTool(tool: Tool): void;
  /** Q: lock or unlock the current tool. */
  toggleToolLock(): void;
  /** Escape: cancel any draft, back to select, unlock. */
  resetTool(): void;
  /** Starts a draft at a scene point if a draw tool is active. */
  beginDraft(point: Point): void;
  /** Updates the draft for the pointer at a scene point (Shift: square or 15 degrees). */
  moveDraft(point: Point, shift: boolean): void;
  /**
   * Commits the draft, or discards it if it is under 3 px on screen (the tool stays). After
   * a commit an unlocked tool returns to select with the new element selected.
   */
  completeDraft(): void;
  /** Discards the draft (Escape, pointercancel, window blur). */
  cancelDraft(): void;
  selectOnly(id: string): void;
  toggleSelected(id: string): void;
  setSelection(ids: Iterable<string>): void;
  clearSelection(): void;
  setSelectionBox(box: Bounds | null): void;
  /** Starts moving these elements: marks them active and saves copies for undo. */
  beginMove(ids: readonly string[]): void;
  /** Total distance from the start. Commits at once, then at most every 50 ms. */
  updateMove(delta: MoveOffset): void;
  /** Commits the final position and clears the move (pointerup, pointercancel, blur). */
  endMove(): void;
  /** Escape: back to the start positions (committed as new versions if needed). */
  cancelMove(): void;
  /** Delete / Backspace: tombstones for the selection. Ignored during a move or transform. */
  deleteSelected(): void;
  /** transformstart: marks the ids active and saves copies for undo. */
  beginTransform(ids: readonly string[]): void;
  /** transformend: commits the converted elements in one commit. */
  endTransform(updated: readonly CanvasElement[]): void;
  /** Escape: drops the transform without committing (the nodes are restored by the caller). */
  cancelTransform(): void;
  /** Starts dragging endpoint `index` of a line or arrow. */
  beginPointEdit(id: string, index: number): void;
  /** Moves the dragged endpoint to a scene point; Shift snaps to 15 degrees. */
  updatePointEdit(point: Point, shift: boolean): void;
  /** Commits the edited line (if it changed) and clears the edit. */
  endPointEdit(): void;
  cancelPointEdit(): void;
  setViewport(viewport: Viewport): void;
  setSelectedIds(ids: Set<string>): void;
  setDraft(draft: CanvasElement | null): void;
  setActiveIds(ids: Set<string>): void;
  setCurrentStyle(style: Partial<CurrentStyle>): void;
  /**
   * Style panel change: sets those fields of currentStyle and, with a selection, applies them
   * to the selected elements in one commit (only elements that change). Ignored during a
   * move, transform or endpoint edit.
   */
  applyStylePatch(patch: StylePatch): void;
}

export type EditorStore = EditorState & EditorActions;

export function createEditorStore(adapter: SyncAdapter) {
  let moveThrottle: Throttle | null = null;

  return createStore<EditorStore>()((set, get) => {
    /** Commits start + total distance for every moved element, if anything changed. */
    const commitMove = () => {
      const move = get().move;
      if (!move) return;
      if (move.delta.dx === move.committed.dx && move.delta.dy === move.committed.dy) return;
      const { elements } = get();
      const changed: CanvasElement[] = [];
      for (const id of move.ids) {
        const element = elements.get(id);
        const start = move.start.get(id);
        if (element && start) {
          changed.push({ ...element, x: start.x + move.delta.dx, y: start.y + move.delta.dy });
        }
      }
      get().commit(changed);
      set({ move: { ...move, committed: { ...move.delta }, committedAny: true } });
    };

    const stopThrottle = () => {
      moveThrottle?.cancel();
      moveThrottle = null;
    };

    return {
      elements: new Map(),
      selectedIds: new Set(),
      tool: DEFAULT_TOOL,
      toolLocked: false,
      viewport: { x: 0, y: 0, scale: 1 },
      draft: null,
      draftOrigin: null,
      activeIds: new Set(),
      currentStyle: DEFAULT_STYLE,
      selectionBox: null,
      move: null,
      transform: null,
      pointEdit: null,

      commit: (changed) => {
        if (changed.length === 0) return;
        const elements = new Map(get().elements);
        const committed = changed.map((element) => {
          const stored = elements.get(element.id);
          const next = stored
            ? bumpElement({
                ...element,
                version: stored.version,
                versionNonce: stored.versionNonce,
              })
            : element;
          elements.set(next.id, next);
          return next;
        });
        // TODO(history): push {before, after} here once history lands (LLD 8.9).
        set({ elements });
        adapter.sendElements(committed);
      },

      hydrate: (loaded) => set({ elements: new Map(loaded.map((el) => [el.id, el])) }),
      setTool: (tool) => set({ tool }),
      selectTool: (tool) => set({ tool, toolLocked: false }),
      lockTool: (tool) => set({ tool, toolLocked: true }),
      toggleToolLock: () => set({ toolLocked: !get().toolLocked }),
      resetTool: () =>
        set({ tool: DEFAULT_TOOL, toolLocked: false, draft: null, draftOrigin: null }),

      beginDraft: (point) => {
        const { tool, currentStyle, elements } = get();
        if (!isDrawTool(tool)) return;
        set({
          draft: startDraft(tool, point, currentStyle, elements.values()),
          draftOrigin: point,
        });
      },
      moveDraft: (point, shift) => {
        const { draft, draftOrigin } = get();
        if (!draft || !draftOrigin) return;
        set({ draft: updateDraft(draft, draftOrigin, point, shift) });
      },
      completeDraft: () => {
        const { draft, viewport, toolLocked } = get();
        if (!draft) return;
        set({ draft: null, draftOrigin: null });
        const element = finishDraft(draft, viewport.scale);
        if (!element) return; // A click, not a drawing: the tool stays active.
        // TODO(history): one history entry per drawn element, pushed by commit (LLD 8.9).
        get().commit([element]);
        if (!toolLocked) set({ tool: DEFAULT_TOOL, selectedIds: new Set([element.id]) });
      },
      cancelDraft: () => set({ draft: null, draftOrigin: null }),
      selectOnly: (id) => set({ selectedIds: new Set([id]) }),
      toggleSelected: (id) => {
        const selectedIds = new Set(get().selectedIds);
        if (selectedIds.has(id)) selectedIds.delete(id);
        else selectedIds.add(id);
        set({ selectedIds });
      },
      setSelection: (ids) => set({ selectedIds: new Set(ids) }),
      clearSelection: () => set({ selectedIds: new Set() }),
      setSelectionBox: (selectionBox) => set({ selectionBox }),

      beginMove: (ids) => {
        const { elements } = get();
        const moving = ids
          .map((id) => elements.get(id))
          .filter((el): el is CanvasElement => !!el && !el.isDeleted && !el.locked);
        if (moving.length === 0) return;
        stopThrottle();
        moveThrottle = createThrottle(commitMove, MOVE_COMMIT_INTERVAL_MS);
        set({
          move: {
            ids: moving.map((el) => el.id),
            start: new Map(moving.map((el) => [el.id, { x: el.x, y: el.y }])),
            originals: moving.map((el) => ({ ...el })),
            delta: { dx: 0, dy: 0 },
            committed: { dx: 0, dy: 0 },
            committedAny: false,
          },
          activeIds: new Set(moving.map((el) => el.id)),
        });
      },
      updateMove: (delta) => {
        const move = get().move;
        if (!move) return;
        set({ move: { ...move, delta: { ...delta } } });
        moveThrottle?.call();
      },
      endMove: () => {
        if (!get().move) return;
        stopThrottle();
        commitMove();
        // TODO(history): one entry for the whole move: before = move.originals, after = the
        // committed elements (LLD 8.9).
        set({ move: null, activeIds: new Set() });
      },
      cancelMove: () => {
        const move = get().move;
        if (!move) return;
        stopThrottle();
        if (move.committedAny) {
          const { elements } = get();
          const reverted: CanvasElement[] = [];
          for (const id of move.ids) {
            const element = elements.get(id);
            const start = move.start.get(id);
            if (element && start) reverted.push({ ...element, x: start.x, y: start.y });
          }
          get().commit(reverted);
        }
        set({ move: null, activeIds: new Set() });
      },
      deleteSelected: () => {
        const { move, transform, pointEdit, selectedIds, elements } = get();
        if (move || transform || pointEdit) return;
        const deleted: CanvasElement[] = [];
        for (const id of selectedIds) {
          const element = elements.get(id);
          if (element && !element.isDeleted) deleted.push({ ...element, isDeleted: true });
        }
        if (deleted.length === 0) return;
        // TODO(history): one entry for the deletion (LLD 8.9).
        get().commit(deleted);
        set({ selectedIds: new Set(), activeIds: new Set(), move: null });
      },
      beginTransform: (ids) => {
        const { elements } = get();
        const originals = ids
          .map((id) => elements.get(id))
          .filter((el): el is CanvasElement => !!el)
          .map((el) => ({ ...el }));
        set({ transform: { ids: [...ids], originals }, activeIds: new Set(ids) });
      },
      endTransform: (updated) => {
        if (!get().transform) return;
        // TODO(history): one entry: before = transform.originals, after = the committed elements.
        if (updated.length > 0) get().commit(updated);
        set({ transform: null, activeIds: new Set() });
      },
      cancelTransform: () => set({ transform: null, activeIds: new Set() }),

      beginPointEdit: (id, index) => {
        const element = get().elements.get(id);
        if (!element || (element.type !== "line" && element.type !== "arrow")) return;
        // preview starts as the same object as original: "unchanged" means preview === original.
        const original = { ...element };
        set({
          pointEdit: { id, index, original, preview: original },
          activeIds: new Set([id]),
        });
      },
      updatePointEdit: (point, shift) => {
        const edit = get().pointEdit;
        if (!edit) return;
        const scene = linearPointsInScene(edit.original);
        const other = edit.index === 0 ? scene[scene.length - 1] : scene[0];
        const target = shift && other ? snapAngle(other, point) : point;
        set({
          pointEdit: { ...edit, preview: moveLinearPoint(edit.original, edit.index, target) },
        });
      },
      endPointEdit: () => {
        const edit = get().pointEdit;
        if (!edit) return;
        set({ pointEdit: null, activeIds: new Set() });
        // TODO(history): one entry: before = edit.original, after = the committed line.
        if (edit.preview !== edit.original) get().commit([edit.preview]);
      },
      cancelPointEdit: () => set({ pointEdit: null, activeIds: new Set() }),
      setViewport: (viewport) => set({ viewport }),
      setSelectedIds: (selectedIds) => set({ selectedIds }),
      setDraft: (draft) => set({ draft }),
      setActiveIds: (activeIds) => set({ activeIds }),
      setCurrentStyle: (style) => set({ currentStyle: { ...get().currentStyle, ...style } }),
      applyStylePatch: (patch) => {
        const { move, transform, pointEdit, selectedIds, elements, currentStyle } = get();
        if (move || transform || pointEdit) return;
        const valid = validStylePatch(patch);
        if (Object.keys(valid).length === 0) return;
        set({ currentStyle: { ...currentStyle, ...valid } });
        const selected: CanvasElement[] = [];
        for (const id of selectedIds) {
          const element = elements.get(id);
          if (element) selected.push(element);
        }
        const changed = applyStyle(selected, valid);
        // TODO(history): one entry per style change (one per slider drag, LLD 8.9).
        if (changed.length > 0) get().commit(changed);
      },
    };
  });
}

export type EditorStoreApi = ReturnType<typeof createEditorStore>;
