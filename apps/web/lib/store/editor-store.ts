import {
  DEFAULT_FONT_SIZE,
  MAX_TEXT_LENGTH,
  applyStyle,
  arrowsBoundTo,
  endpointBinding,
  findBindingTarget,
  recomputeBoundArrows,
  unbindMovedArrows,
  bringForward,
  bringToFront,
  bumpElement,
  expandToGroups,
  groupElements,
  pasteElements,
  sendBackward,
  shouldAccept,
  sendToBack,
  ungroupElements,
  emptyHistory,
  mergeEntries,
  pushEntry,
  redo as redoHistory,
  undo as undoHistory,
  linearPointsInScene,
  MAX_SCENE_ELEMENTS,
  moveLinearPoint,
  snapAngle,
  validStylePatch,
} from "@repo/common";
import type { History, HistoryEntry, StylePatch } from "@repo/common";
import type { Bounds, CanvasElement, Point, Role, Viewport } from "@repo/common";
import { createStore } from "zustand/vanilla";
import { PASTE_OFFSET_PX } from "../canvas/clipboard";
import { finishDraft, isDrawTool, startDraft, updateDraft } from "../canvas/draw-tool";
import { erasableAlong } from "../canvas/eraser";
import { visibleInZOrder } from "../canvas/element-props";
import type { MoveOffset } from "../canvas/element-props";
import { DEFAULT_FONT_STACK } from "../canvas/fonts";
import { applyTextEdit, canHoldText, fitTextElement, newTextElement } from "../canvas/text-edit";
import { measureText as konvaMeasureText } from "../canvas/text-measure";
import type { MeasureText } from "../canvas/text-measure";
import { createThrottle } from "../canvas/throttle";
import type { Throttle } from "../canvas/throttle";
import { sweepCursors } from "../canvas/cursor-expiry";
import type {
  Collaborators,
  CursorPatch,
  RemoteCursor,
  RemoteCursors,
  SyncAdapter,
} from "../sync/sync-adapter";
import { DEFAULT_TOOL, isViewerTool } from "./tools";
import type { Tool } from "./tools";

/** OWNER, EDITOR and guests (null: /draw) edit; a VIEWER is read-only (PRD COL-2). */
export function canEditRole(role: Role | null): boolean {
  return role !== "VIEWER";
}

/** The "View only" hint for a viewer's editing shortcut shows at most this often. */
export const READ_ONLY_HINT_INTERVAL_MS = 3000;

/** What setRole cancelled on a downgrade to VIEWER (for the notice). */
export interface RoleChange {
  /** An open text edit was discarded (its text was not saved). */
  discardedText: boolean;
}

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

export const DEFAULT_STYLE: CurrentStyle = {
  strokeColor: "#1e1e1e",
  fillColor: "transparent",
  strokeWidth: 2,
  strokeStyle: "solid",
  opacity: 100,
  roundness: null,
  fontSize: DEFAULT_FONT_SIZE,
  fontFamily: DEFAULT_FONT_STACK,
  textAlign: "left",
};

/** Commit interval while moving, so collaborators see live movement (LLD 8.5 item 4). */
export const MOVE_COMMIT_INTERVAL_MS = 50;

/** An in-progress move of the selection. Local only; never sent to the adapter. */
export interface MoveState {
  ids: string[];
  /** Positions at beginMove. Committed positions are always start + total distance. */
  start: Map<string, Point>;
  /** Copies of the elements at beginMove (the undo entry's "before"). */
  originals: CanvasElement[];
  /** Total distance from the start (scene units). */
  delta: MoveOffset;
  /** The part of delta already committed. */
  committed: MoveOffset;
  /** Whether any position was committed yet (cancel must then commit a revert). */
  committedAny: boolean;
  /** Alt-drag: the duplicates being moved (cancel deletes them instead of reverting). */
  duplicatedIds?: string[];
  /** Alt-drag: the selection before the duplicates replaced it (restored on cancel). */
  selectionBefore?: string[];
  /** Arrows bound to the moving shapes (not moving themselves): previewed while dragging. */
  boundArrowIds: string[];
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
  /** Copies of the elements at transformstart (the undo entry's "before"). */
  originals: CanvasElement[];
  /** Arrows bound to the transformed shapes (not transformed themselves). */
  boundArrowIds: string[];
  /** The transformed elements as of the last animation frame (bound-arrow preview). */
  preview: CanvasElement[] | null;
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

/** An open text edit (LLD 8.7). Local only; the result is committed when it is saved. */
export interface TextEditState {
  id: string;
  /** A new text element: it is only in the store once saved (empty new text is discarded). */
  isNew: boolean;
  /** New text: the element to save. Existing: a copy from when the edit opened. */
  element: CanvasElement;
  /** What is typed so far (capped at MAX_TEXT_LENGTH). */
  text: string;
}

/** An in-progress eraser drag (LLD 8.5 item 6). Local only; committed on pointerup. */
export interface EraseState {
  /** Elements to erase (whole groups, never locked ones), drawn faded meanwhile. */
  ids: ReadonlySet<string>;
  /** The last pointer point (scene); the next drag segment starts here. */
  last: Point;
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
  textEdit: TextEditState | null;
  erase: EraseState | null;
  /** Undo and redo stacks (LLD 8.9). In memory only: cleared on refresh. */
  history: History;
  /** While open, history commits merge into one pending entry (continuous actions). */
  historyGroup: { entry: HistoryEntry | null } | null;
  /** The caller's role on a signed-in canvas (from the server); null for guests. */
  role: Role | null;
  /** canEditRole(role): always set together with role (setRole). False: read-only viewer. */
  canEdit: boolean;
  /** Bumped (throttled) when a viewer tries an edit; drives the "View only" hint. */
  readOnlyHints: number;
  /** Who is online in the room (presence), apart from the elements. Empty for guests. */
  collaborators: Collaborators;
  /** Other users' pointers (overlay layer only). Never committed, never in history. */
  remoteCursors: RemoteCursors;
  /** True after the first hydrate. With `waitForLoad`, commits are ignored until then. */
  loaded: boolean;
  /**
   * Bumped by every local commit (in the same store update), never by remote updates. The
   * signal for work that follows the user's own edits (thumbnails).
   */
  localCommits: number;
}

export interface CommitOptions {
  /** Record an undo entry built from the final set of committed elements. */
  history?: boolean;
}

export interface EditorActions {
  /**
   * The only way to change elements. Elements already in the store are bumped relative to
   * the stored version; new elements are stored as given (version 1 from createElement).
   * Writes the store, then hands the stored versions to the sync adapter.
   */
  commit(changed: readonly CanvasElement[], options?: CommitOptions): void;
  /** Starts merging history commits into one entry (drag, slider, ...). */
  beginHistoryGroup(): void;
  /** Records the merged entry, unless it changed nothing. */
  endHistoryGroup(): void;
  /**
   * Re-applies the latest entry's before-state as new versions and selects its visible
   * elements. Ignored during a gesture or an open history group. Returns whether it acted.
   */
  undo(): boolean;
  /** Same with the after-state of the latest undone entry. */
  redo(): boolean;
  /**
   * Remote or batch updates (fed once per animation frame by a FrameBatcher, LLD 8.8): stores
   * the copies `shouldAccept` prefers, as given (no bump, no history, not sent back), in one
   * store update. Elements in activeIds are skipped. Called by the WsAdapter's FrameBatcher.
   */
  applyRemoteElements(elements: readonly CanvasElement[]): void;
  /** Replaces the scene with loaded elements. Does not bump or send them. */
  hydrate(elements: readonly CanvasElement[]): void;
  /**
   * The server's copy wins (WsAdapter re-sync after a refused change): replaces the scene as
   * given, without bump, history or send; the selection keeps only ids that still exist.
   */
  replaceElements(elements: readonly CanvasElement[]): void;
  /**
   * Sets role and canEdit together. A downgrade to VIEWER drops any gesture, text edit and
   * history group without committing, and a draw tool goes back to select.
   */
  setRole(role: Role | null): RoleChange;
  /** A viewer tried to edit: shows the "View only" hint (at most every few seconds). */
  noteReadOnly(): void;
  setCollaborators(collaborators: Collaborators): void;
  /** Points replace, null removes. Keeps the same map when nothing changes. */
  updateRemoteCursors(patch: CursorPatch): void;
  clearRemoteCursors(): void;
  /** Marks silent cursors stale and drops faded ones (cursor-expiry.ts). */
  sweepRemoteCursors(now: number): void;
  /** This user's pointer, straight to the adapter (null: left the canvas). Nothing else. */
  sendCursor(point: Point | null): void;
  setTool(tool: Tool): void;
  /** Toolbar click or shortcut: select the tool and clear the lock. */
  selectTool(tool: Tool): void;
  /** Toolbar double-click: select the tool and lock it. */
  lockTool(tool: Tool): void;
  /** Q: lock or unlock the current tool. */
  toggleToolLock(): void;
  /** Escape: cancel any draft, back to select, unlock. */
  resetTool(): void;
  /**
   * Starts a draft at a scene point if a draw tool is active. An arrow starting near a shape
   * outline binds there (unless bind is false: Ctrl/Cmd held).
   */
  beginDraft(point: Point, options?: { bind?: boolean }): void;
  /**
   * Updates the draft for the pointer at a scene point (Shift: square or 15 degrees). An
   * arrow end near a shape outline snaps onto it and binds (beats Shift; bind false: never).
   */
  moveDraft(point: Point, shift: boolean, bind?: boolean): void;
  /**
   * Commits the draft, or discards it if it is under 3 px on screen (the tool stays). After
   * a commit an unlocked tool returns to select with the new element selected.
   */
  completeDraft(): void;
  /** Discards the draft (Escape, pointercancel, window blur). */
  cancelDraft(): void;
  /** Eraser pointerdown: starts a drag and marks what is under the point. */
  beginErase(point: Point): void;
  /** Eraser pointermove: marks everything hit along the path from the last point. */
  eraseTo(point: Point): void;
  /** Eraser pointerup: tombstones for every marked element in ONE commit and undo step. */
  endErase(): void;
  /** Escape, pointercancel, window blur: drops the drag without erasing anything. */
  cancelErase(): void;
  selectOnly(id: string): void;
  toggleSelected(id: string): void;
  setSelection(ids: Iterable<string>): void;
  clearSelection(): void;
  setSelectionBox(box: Bounds | null): void;
  /** Starts moving these elements: marks them active and saves copies for undo. */
  beginMove(ids: readonly string[], options?: { duplicate?: boolean }): void;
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
  /** During a transform (once per frame): the converted elements, for the bound-arrow preview. */
  previewTransform(updated: readonly CanvasElement[]): void;
  /**
   * transformend: commits the converted elements in one commit. Arrows transformed without
   * their bound shapes lose those bindings.
   */
  endTransform(updated: readonly CanvasElement[]): void;
  /** Escape: drops the transform without committing (the nodes are restored by the caller). */
  cancelTransform(): void;
  /** Starts dragging endpoint `index` of a line or arrow. */
  beginPointEdit(id: string, index: number): void;
  /**
   * Moves the dragged endpoint to a scene point; Shift snaps to 15 degrees. An arrow end
   * near a shape outline snaps onto it and binds (beats Shift); bind false (Ctrl/Cmd) or
   * anywhere else clears that end's binding.
   */
  updatePointEdit(point: Point, shift: boolean, bind?: boolean): void;
  /** Commits the edited line (if it changed) and clears the edit. */
  endPointEdit(): void;
  cancelPointEdit(): void;
  /**
   * Opens the text editor for an element that can hold text (text, shape, arrow), selecting
   * it. Ignored during another gesture or edit. Returns whether it opened.
   */
  editText(id: string): boolean;
  /** Opens the text editor for a new, empty text element at a scene point. */
  createText(point: Point): boolean;
  /** The text typed so far. */
  updateTextEdit(text: string): void;
  /**
   * Saves the open edit as one undo step (nothing if unchanged; new blank text is
   * discarded) and closes it. A second call does nothing. An unlocked text tool returns to
   * select.
   */
  endTextEdit(): void;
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
  /** The selected live elements, grown to whole groups (what copy and duplicate take). */
  copySelection(): CanvasElement[];
  /**
   * Adds copies of `source` (new ids and groups, on top) moved by `offset`, as one undo
   * step, selects them and switches to the select tool. Returns whether it acted.
   */
  pasteIntoScene(source: readonly CanvasElement[], offset: Point): boolean;
  /** Ctrl/Cmd+D: copies of the selection 10 screen px away. */
  duplicateSelected(): boolean;
  /** Layer order for the selection (whole groups move together); one undo step. */
  reorderSelected(placement: "front" | "back" | "forward" | "backward"): boolean;
  /** Ctrl/Cmd+G: one new outermost group for the selection (needs two or more). */
  groupSelected(): boolean;
  /** Ctrl/Cmd+Shift+G: removes the outermost group of the selected elements. */
  ungroupSelected(): boolean;
  /** A gesture, text edit or history group is in progress (most actions are ignored). */
  isBusy(): boolean;
  /**
   * JSON import (LLD 9): copies of `source` with new ids, groups and bindings
   * (pasteElements), moved by `offset`, in ONE commit with ONE undo step. "replace" also
   * tombstones every live element in that commit and clears the selection; "add" selects
   * the copies. Returns "imported", or why nothing changed.
   */
  importScene(source: readonly CanvasElement[], mode: ImportMode, offset: Point): ImportResult;
}

export type ImportMode = "replace" | "add";
export type ImportResult = "imported" | "busy" | "empty" | "tooMany" | "readOnly";

const REORDER = {
  front: bringToFront,
  back: sendToBack,
  forward: bringForward,
  backward: sendBackward,
} as const;

export type EditorStore = EditorState & EditorActions;

export interface EditorStoreOptions {
  /** Text measurement; Konva's by default (unit tests pass a fake, Konva cannot measure in Node). */
  measureText?: MeasureText;
  /**
   * Ignore commits until the first hydrate (the Editor always sets it), so nothing drawn on
   * an empty scene before the real one arrives can be sent and overwrite the server copy.
   */
  waitForLoad?: boolean;
  /** Clock for the read-only hint throttle (tests pass a fake). */
  now?: () => number;
}

export function createEditorStore(adapter: SyncAdapter, storeOptions: EditorStoreOptions = {}) {
  let moveThrottle: Throttle | null = null;
  let lastReadOnlyHint = Number.NEGATIVE_INFINITY;
  const measure = storeOptions.measureText ?? konvaMeasureText;
  const now = storeOptions.now ?? Date.now;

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
      // An arrow moved without its bound shapes loses those bindings.
      get().commit(unbindMovedArrows(changed, new Set(move.ids)), { history: true });
      set({ move: { ...move, committed: { ...move.delta }, committedAny: true } });
    };

    const stopThrottle = () => {
      moveThrottle?.cancel();
      moveThrottle = null;
    };

    const busy = () => {
      const { draft, move, transform, pointEdit, textEdit, erase, historyGroup } = get();
      return !!(draft || move || transform || pointEdit || textEdit || erase || historyGroup);
    };

    /** A VIEWER: every action that changes elements does nothing (commit too). */
    const readOnly = () => !get().canEdit;
    /** A viewer may only pick select and hand. */
    const toolAllowed = (tool: Tool) => get().canEdit || isViewerTool(tool);

    /** Selected live elements, grown to whole groups. */
    const selectedElements = (): CanvasElement[] => {
      const { selectedIds, elements } = get();
      return [...expandToGroups(selectedIds, elements)]
        .map((id) => elements.get(id))
        .filter((el): el is CanvasElement => !!el);
    };

    /** Commits an undo/redo result (no new entry) and selects its visible elements. */
    const applyHistoryStep = (
      result: { history: History; elements: CanvasElement[] } | null,
    ): boolean => {
      if (!result) return false;
      set({ history: result.history });
      get().commit(result.elements);
      const visible = result.elements.filter((el) => !el.isDeleted).map((el) => el.id);
      set({ selectedIds: new Set(visible) });
      return true;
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
      textEdit: null,
      erase: null,
      history: emptyHistory(),
      historyGroup: null,
      role: null,
      canEdit: canEditRole(null),
      readOnlyHints: 0,
      collaborators: new Map(),
      remoteCursors: new Map(),
      loaded: false,
      localCommits: 0,

      commit: (changed, options) => {
        if (changed.length === 0 || readOnly()) return;
        if (storeOptions.waitForLoad && !get().loaded) return;
        const stored = get().elements;
        const elements = new Map(stored);
        const bumpFrom = (element: CanvasElement, previous: CanvasElement | undefined) =>
          previous
            ? bumpElement({
                ...element,
                version: previous.version,
                versionNonce: previous.versionNonce,
              })
            : element;
        const committed = changed.map((element) => {
          const next = bumpFrom(element, elements.get(element.id));
          elements.set(next.id, next);
          return next;
        });
        // Arrows bound to changed shapes follow them in the SAME commit (LLD 8.6): their
        // versions bump, so they sync with the shapes. Local commits only: remote updates
        // (applyRemoteElements) never run this, they arrive with their arrows already moved
        // by the sender (recomputing would bump versions in a loop).
        const changedIds = new Set(committed.map((el) => el.id));
        for (const arrow of recomputeBoundArrows(elements, changedIds)) {
          // Bumped once relative to the stored version, also when the arrow itself changed.
          const next = bumpFrom(arrow, stored.get(arrow.id) ?? elements.get(arrow.id));
          elements.set(next.id, next);
          let index = committed.length - 1;
          while (index >= 0 && committed[index]?.id !== next.id) index--;
          if (index >= 0) committed[index] = next;
          else committed.push(next);
        }
        const update: Partial<EditorState> = { elements, localCommits: get().localCommits + 1 };
        if (options?.history) {
          // Built from the FINAL set of committed elements, so the bound arrows commit adds
          // itself are part of the same undo step.
          const entry: HistoryEntry = {
            before: committed
              .map((el) => stored.get(el.id))
              .filter((el): el is CanvasElement => !!el),
            after: committed,
          };
          const group = get().historyGroup;
          if (group) {
            update.historyGroup = { entry: group.entry ? mergeEntries(group.entry, entry) : entry };
          } else {
            update.history = pushEntry(get().history, entry);
          }
        }
        set(update);
        adapter.sendElements(committed);
      },

      beginHistoryGroup: () => {
        if (!get().historyGroup) set({ historyGroup: { entry: null } });
      },
      endHistoryGroup: () => {
        const group = get().historyGroup;
        if (!group) return;
        set({
          historyGroup: null,
          history: group.entry ? pushEntry(get().history, group.entry) : get().history,
        });
      },
      undo: () =>
        busy() || readOnly() ? false : applyHistoryStep(undoHistory(get().history, get().elements)),
      redo: () =>
        busy() || readOnly() ? false : applyHistoryStep(redoHistory(get().history, get().elements)),

      applyRemoteElements: (incoming) => {
        const { elements, activeIds, selectedIds } = get();
        let next: Map<string, CanvasElement> | null = null;
        let deselect = false;
        for (const element of incoming) {
          if (activeIds.has(element.id) || !shouldAccept(elements.get(element.id), element))
            continue;
          next ??= new Map(elements);
          next.set(element.id, element);
          if (element.isDeleted && selectedIds.has(element.id)) deselect = true;
        }
        if (!next) return;
        // A remote deletion leaves the selection (for viewers too: they only select).
        const update: Partial<EditorState> = { elements: next };
        if (deselect) {
          update.selectedIds = new Set([...selectedIds].filter((id) => !next.get(id)?.isDeleted));
        }
        set(update);
      },
      hydrate: (loaded) =>
        set({ elements: new Map(loaded.map((el) => [el.id, el])), loaded: true }),
      replaceElements: (server) => {
        const elements = new Map(server.map((el) => [el.id, el]));
        const selectedIds = new Set(
          [...get().selectedIds].filter((id) => elements.get(id)?.isDeleted === false),
        );
        set({ elements, selectedIds });
      },
      setRole: (role) => {
        const canEdit = canEditRole(role);
        if (canEdit || readOnly()) {
          set({ role, canEdit });
          return { discardedText: false };
        }
        // Downgrade to VIEWER: drop whatever is in progress without committing (the
        // adapter then takes the server copy, so anything half-sent is reset too).
        stopThrottle();
        const { tool, textEdit } = get();
        set({
          role,
          canEdit,
          draft: null,
          draftOrigin: null,
          move: null,
          transform: null,
          pointEdit: null,
          textEdit: null,
          erase: null,
          historyGroup: null,
          activeIds: new Set(),
          toolLocked: false,
          ...(isViewerTool(tool) ? {} : { tool: DEFAULT_TOOL }),
        });
        return { discardedText: textEdit !== null };
      },
      noteReadOnly: () => {
        const at = now();
        if (at - lastReadOnlyHint < READ_ONLY_HINT_INTERVAL_MS) return;
        lastReadOnlyHint = at;
        set({ readOnlyHints: get().readOnlyHints + 1 });
      },
      setCollaborators: (collaborators) => set({ collaborators }),
      updateRemoteCursors: (patch) => {
        const current = get().remoteCursors;
        let next: Map<string, RemoteCursor> | null = null;
        for (const [userId, cursor] of patch) {
          if (cursor === null && !current.has(userId)) continue;
          next ??= new Map(current);
          if (cursor === null) next.delete(userId);
          else next.set(userId, cursor);
        }
        if (next) set({ remoteCursors: next });
      },
      clearRemoteCursors: () => {
        if (get().remoteCursors.size > 0) set({ remoteCursors: new Map() });
      },
      sweepRemoteCursors: (now) => {
        const current = get().remoteCursors;
        const next = sweepCursors(current, now);
        if (next !== current) set({ remoteCursors: next });
      },
      sendCursor: (point) => adapter.sendCursor?.(point),
      setTool: (tool) => {
        if (toolAllowed(tool)) set({ tool });
      },
      selectTool: (tool) => {
        if (toolAllowed(tool)) set({ tool, toolLocked: false });
      },
      lockTool: (tool) => {
        if (toolAllowed(tool)) set({ tool, toolLocked: true });
      },
      toggleToolLock: () => set({ toolLocked: !get().toolLocked }),
      resetTool: () =>
        set({ tool: DEFAULT_TOOL, toolLocked: false, draft: null, draftOrigin: null, erase: null }),

      beginDraft: (point, options) => {
        const { tool, currentStyle, elements, viewport } = get();
        if (!isDrawTool(tool) || readOnly()) return;
        // An arrow starting near a shape outline starts ON it, bound.
        const target =
          tool === "arrow" && options?.bind !== false
            ? findBindingTarget(visibleInZOrder(elements), point, viewport.scale)
            : null;
        const origin = target?.point ?? point;
        const draft = startDraft(tool, origin, currentStyle, elements.values());
        set({
          draft:
            target && draft.type === "arrow" ? { ...draft, startBinding: target.binding } : draft,
          draftOrigin: origin,
        });
      },
      moveDraft: (point, shift, bind = true) => {
        const { draft, draftOrigin, elements, viewport } = get();
        if (!draft || !draftOrigin) return;
        if (draft.type !== "arrow") {
          set({ draft: updateDraft(draft, draftOrigin, point, shift, viewport.scale) });
          return;
        }
        const other = draft.startBinding
          ? { binding: draft.startBinding, point: draftOrigin }
          : null;
        const target = bind
          ? endpointBinding(visibleInZOrder(elements), point, viewport.scale, other)
          : null;
        // Binding beats the Shift angle snap.
        const next = target
          ? updateDraft(draft, draftOrigin, target.point, false)
          : updateDraft(draft, draftOrigin, point, shift);
        set({
          draft: next.type === "arrow" ? { ...next, endBinding: target?.binding ?? null } : next,
        });
      },
      completeDraft: () => {
        const { draft, viewport, toolLocked } = get();
        if (!draft) return;
        set({ draft: null, draftOrigin: null });
        if (readOnly()) return;
        const element = finishDraft(draft, viewport.scale);
        if (!element) return; // A click, not a drawing: the tool stays active.
        get().commit([element], { history: true });
        // Freedraw always stays active, like a locked tool (LLD 8.5 item 1).
        if (!toolLocked && element.type !== "freedraw") {
          set({ tool: DEFAULT_TOOL, selectedIds: new Set([element.id]) });
        }
      },
      cancelDraft: () => set({ draft: null, draftOrigin: null }),

      beginErase: (point) => {
        if (get().tool !== "eraser" || busy() || readOnly()) return;
        set({ erase: { ids: new Set(), last: point } });
        get().eraseTo(point);
      },
      eraseTo: (point) => {
        const { erase, elements, viewport } = get();
        if (!erase) return;
        const hits = erasableAlong(elements.values(), erase.last, point, viewport.scale);
        const fresh = hits.filter((id) => !erase.ids.has(id));
        // Whole groups go together (never their locked members).
        const ids =
          fresh.length > 0
            ? new Set([...erase.ids, ...expandToGroups(fresh, elements)])
            : erase.ids;
        set({ erase: { ids, last: point } });
      },
      endErase: () => {
        const { erase, elements, selectedIds } = get();
        if (!erase) return;
        set({ erase: null });
        if (readOnly()) return;
        const deleted: CanvasElement[] = [];
        for (const id of erase.ids) {
          const element = elements.get(id);
          if (element && !element.isDeleted && !element.locked) {
            deleted.push({ ...element, isDeleted: true });
          }
        }
        if (deleted.length === 0) return;
        // One commit: one undo step, bound arrows unbound in the same commit (LLD 8.6).
        get().commit(deleted, { history: true });
        set({ selectedIds: new Set([...selectedIds].filter((id) => !erase.ids.has(id))) });
      },
      cancelErase: () => set({ erase: null }),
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

      beginMove: (ids, options) => {
        if (readOnly()) return; // Viewers select (outline only), never move.
        const { elements } = get();
        let moving = ids
          .map((id) => elements.get(id))
          .filter((el): el is CanvasElement => !!el && !el.isDeleted && !el.locked);
        if (moving.length === 0) return;
        let duplicate: Pick<MoveState, "duplicatedIds" | "selectionBefore"> = {};
        if (options?.duplicate) {
          if (busy()) return;
          // Alt-drag: the copies are created inside the move's history group, so creation
          // plus the final position is ONE undo step (and a cancel leaves none).
          const selectionBefore = [...get().selectedIds];
          get().beginHistoryGroup();
          const copies = pasteElements(moving, { x: 0, y: 0 }, elements.values());
          get().commit(copies, { history: true });
          set({ selectedIds: new Set(copies.map((el) => el.id)) });
          moving = copies;
          duplicate = { duplicatedIds: copies.map((el) => el.id), selectionBefore };
          // Copied arrows are bound to the copied shapes (pasteElements remaps bindings), so
          // they follow like in a normal move.
        }
        // Arrows bound to the moving shapes follow them (commit recomputes them; the scene
        // layer previews them between commits) and ignore remote edits meanwhile.
        const movingIds = new Set(moving.map((el) => el.id));
        const boundArrowIds = arrowsBoundTo(get().elements.values(), movingIds);
        stopThrottle();
        moveThrottle = createThrottle(commitMove, MOVE_COMMIT_INTERVAL_MS);
        // All throttled commits of this move merge into one undo entry.
        get().beginHistoryGroup();
        set({
          move: {
            ...duplicate,
            ids: moving.map((el) => el.id),
            start: new Map(moving.map((el) => [el.id, { x: el.x, y: el.y }])),
            originals: moving.map((el) => ({ ...el })),
            delta: { dx: 0, dy: 0 },
            committed: { dx: 0, dy: 0 },
            committedAny: false,
            boundArrowIds,
          },
          activeIds: new Set([...movingIds, ...boundArrowIds]),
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
        set({ move: null, activeIds: new Set() });
        get().endHistoryGroup();
      },
      cancelMove: () => {
        const move = get().move;
        if (!move) return;
        stopThrottle();
        if (move.duplicatedIds) {
          // Alt-drag cancelled: delete the duplicates (created and deleted in the same group,
          // so no undo step is recorded) and give the originals their selection back.
          const { elements } = get();
          const removed = move.duplicatedIds
            .map((id) => elements.get(id))
            .filter((el): el is CanvasElement => !!el)
            .map((el) => ({ ...el, isDeleted: true }));
          get().commit(removed, { history: true });
          set({
            move: null,
            activeIds: new Set(),
            selectedIds: new Set(move.selectionBefore ?? []),
          });
          get().endHistoryGroup();
          return;
        }
        if (move.committedAny) {
          const { elements } = get();
          const reverted: CanvasElement[] = [];
          for (const id of move.ids) {
            const element = elements.get(id);
            const start = move.start.get(id);
            if (element && start) reverted.push({ ...element, x: start.x, y: start.y });
          }
          get().commit(reverted, { history: true });
        }
        set({ move: null, activeIds: new Set() });
        // Back where it started: the merged entry changes nothing and is dropped.
        get().endHistoryGroup();
      },
      deleteSelected: () => {
        const { move, transform, pointEdit, textEdit, selectedIds, elements } = get();
        if (move || transform || pointEdit || textEdit || readOnly()) return;
        const deleted: CanvasElement[] = [];
        for (const id of selectedIds) {
          const element = elements.get(id);
          if (element && !element.isDeleted) deleted.push({ ...element, isDeleted: true });
        }
        if (deleted.length === 0) return;
        get().commit(deleted, { history: true });
        set({ selectedIds: new Set(), activeIds: new Set(), move: null });
      },
      beginTransform: (ids) => {
        if (readOnly()) return;
        const { elements } = get();
        const originals = ids
          .map((id) => elements.get(id))
          .filter((el): el is CanvasElement => !!el)
          .map((el) => ({ ...el }));
        const boundArrowIds = arrowsBoundTo(elements.values(), new Set(ids));
        set({
          transform: { ids: [...ids], originals, boundArrowIds, preview: null },
          activeIds: new Set([...ids, ...boundArrowIds]),
        });
      },
      previewTransform: (updated) => {
        const transform = get().transform;
        if (transform) set({ transform: { ...transform, preview: [...updated] } });
      },
      endTransform: (updated) => {
        const transform = get().transform;
        if (!transform) return;
        const changed = unbindMovedArrows(updated, new Set(transform.ids));
        if (changed.length > 0) get().commit(changed, { history: true });
        set({ transform: null, activeIds: new Set() });
      },
      cancelTransform: () => set({ transform: null, activeIds: new Set() }),

      beginPointEdit: (id, index) => {
        const element = get().elements.get(id);
        if (readOnly() || !element || (element.type !== "line" && element.type !== "arrow")) return;
        // preview starts as the same object as original: "unchanged" means preview === original.
        const original = { ...element };
        set({
          pointEdit: { id, index, original, preview: original },
          activeIds: new Set([id]),
        });
      },
      updatePointEdit: (point, shift, bind = true) => {
        const edit = get().pointEdit;
        if (!edit) return;
        const { original } = edit;
        const scene = linearPointsInScene(original);
        const other = edit.index === 0 ? scene[scene.length - 1] : scene[0];
        if (original.type !== "arrow") {
          const target = shift && other ? snapAngle(other, point) : point;
          set({ pointEdit: { ...edit, preview: moveLinearPoint(original, edit.index, target) } });
          return;
        }
        const field = edit.index === 0 ? "startBinding" : "endBinding";
        const otherBinding = edit.index === 0 ? original.endBinding : original.startBinding;
        const { elements, viewport } = get();
        const binding =
          bind && other
            ? endpointBinding(visibleInZOrder(elements), point, viewport.scale, {
                binding: otherBinding,
                point: other,
              })
            : null;
        // Binding beats the Shift angle snap.
        const end = binding?.point ?? (shift && other ? snapAngle(other, point) : point);
        set({
          pointEdit: {
            ...edit,
            preview: {
              ...moveLinearPoint(original, edit.index, end),
              [field]: binding?.binding ?? null,
            },
          },
        });
      },
      endPointEdit: () => {
        const edit = get().pointEdit;
        if (!edit) return;
        set({ pointEdit: null, activeIds: new Set() });
        if (edit.preview !== edit.original) get().commit([edit.preview], { history: true });
      },
      cancelPointEdit: () => set({ pointEdit: null, activeIds: new Set() }),

      editText: (id) => {
        const element = get().elements.get(id);
        if (busy() || readOnly() || !element || !canHoldText(element)) return false;
        set({
          textEdit: { id, isNew: false, element: { ...element }, text: element.text ?? "" },
          selectedIds: new Set([id]),
          activeIds: new Set([id]),
        });
        return true;
      },
      createText: (point) => {
        if (busy() || readOnly()) return false;
        const { currentStyle, elements } = get();
        const element = newTextElement(point, currentStyle, elements.values());
        set({
          textEdit: { id: element.id, isNew: true, element, text: "" },
          selectedIds: new Set(),
          activeIds: new Set([element.id]),
        });
        return true;
      },
      updateTextEdit: (text) => {
        const edit = get().textEdit;
        if (edit) set({ textEdit: { ...edit, text: text.slice(0, MAX_TEXT_LENGTH) } });
      },
      endTextEdit: () => {
        const edit = get().textEdit;
        if (!edit) return; // Already saved (Escape, then the blur it causes).
        const { tool, toolLocked } = get();
        set({
          textEdit: null,
          activeIds: new Set(),
          ...(tool === "text" && !toolLocked ? { tool: DEFAULT_TOOL } : {}),
        });
        if (readOnly()) return;
        // The stored element, so style changes made while typing are kept.
        const base = edit.isNew ? edit.element : get().elements.get(edit.id);
        const result = base && canHoldText(base) ? applyTextEdit(base, edit.text, measure) : null;
        if (edit.isNew && (!result || result.isDeleted)) {
          set({ selectedIds: new Set() }); // Empty new text is discarded.
          return;
        }
        if (result) get().commit([result], { history: true });
        const saved = result ?? base;
        set({ selectedIds: new Set(saved && !saved.isDeleted ? [edit.id] : []) });
      },
      setViewport: (viewport) => set({ viewport }),
      setSelectedIds: (selectedIds) => set({ selectedIds }),
      setDraft: (draft) => set({ draft }),
      setActiveIds: (activeIds) => set({ activeIds }),
      setCurrentStyle: (style) => set({ currentStyle: { ...get().currentStyle, ...style } }),
      applyStylePatch: (patch) => {
        const { move, transform, pointEdit, selectedIds, elements, currentStyle } = get();
        if (move || transform || pointEdit || readOnly()) return;
        const valid = validStylePatch(patch);
        if (Object.keys(valid).length === 0) return;
        set({ currentStyle: { ...currentStyle, ...valid } });
        const selected: CanvasElement[] = [];
        for (const id of selectedIds) {
          const element = elements.get(id);
          if (element) selected.push(element);
        }
        const edit = get().textEdit;
        if (edit?.isNew) {
          // New text being typed is not in the store yet: style it directly.
          const [styled] = applyStyle([edit.element], valid);
          if (styled) set({ textEdit: { ...edit, element: styled } });
        }
        const changed = applyStyle(selected, valid).map((el) => {
          // A new size or family changes the text's size: measure it for real, keeping the
          // textAlign edge (applyStyle's ratio is only an estimate).
          const before = elements.get(el.id);
          if (el.type !== "text" || before?.type !== "text") return el;
          if (el.fontSize === before.fontSize && el.fontFamily === before.fontFamily) return el;
          const { x, y, width, height } = before;
          return fitTextElement({ ...el, x, y, width, height }, el.text ?? "", measure);
        });
        // One entry per change; a slider drag wraps its changes in a history group.
        if (changed.length > 0) get().commit(changed, { history: true });
      },

      copySelection: () => selectedElements().map((el) => ({ ...el })),
      pasteIntoScene: (source, offset) => {
        if (busy() || readOnly()) return false;
        const pasted = pasteElements(source, offset, get().elements.values());
        if (pasted.length === 0) return false;
        get().commit(pasted, { history: true });
        set({
          selectedIds: new Set(pasted.map((el) => el.id)),
          tool: DEFAULT_TOOL,
          toolLocked: false,
        });
        return true;
      },
      duplicateSelected: () => {
        if (busy() || readOnly()) return false;
        const source = selectedElements();
        if (source.length === 0) return false;
        const step = PASTE_OFFSET_PX / get().viewport.scale;
        return get().pasteIntoScene(source, { x: step, y: step });
      },
      reorderSelected: (placement) => {
        if (busy() || readOnly()) return false;
        const { elements, selectedIds } = get();
        const changed = REORDER[placement]([...elements.values()], selectedIds);
        if (changed.length === 0) return false;
        get().commit(changed, { history: true });
        return true;
      },
      groupSelected: () => {
        if (busy() || readOnly()) return false;
        const changed = groupElements(selectedElements());
        if (changed.length === 0) return false;
        get().commit(changed, { history: true });
        return true;
      },
      ungroupSelected: () => {
        if (busy() || readOnly()) return false;
        const changed = ungroupElements(selectedElements());
        if (changed.length === 0) return false;
        get().commit(changed, { history: true });
        return true;
      },
      isBusy: busy,
      importScene: (source, mode, offset) => {
        if (readOnly()) return "readOnly";
        if (busy()) return "busy";
        const { elements } = get();
        const pasted = pasteElements(source, offset, elements.values());
        if (pasted.length === 0) return "empty";
        const live = [...elements.values()].filter((el) => !el.isDeleted);
        const total = pasted.length + (mode === "add" ? live.length : 0);
        if (total > MAX_SCENE_ELEMENTS) return "tooMany";
        const removed = mode === "replace" ? live.map((el) => ({ ...el, isDeleted: true })) : [];
        get().commit([...removed, ...pasted], { history: true });
        set({
          selectedIds: new Set(mode === "add" ? pasted.map((el) => el.id) : []),
          tool: DEFAULT_TOOL,
          toolLocked: false,
        });
        return "imported";
      },
    };
  });
}

export type EditorStoreApi = ReturnType<typeof createEditorStore>;
