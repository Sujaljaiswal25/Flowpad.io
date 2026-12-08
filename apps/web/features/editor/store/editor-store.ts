import {
  DEFAULT_FONT_SIZE,
  MAX_TEXT_LENGTH,
  applyStyle,
  arrowsBoundTo,
  bumpBase,
  classifyRemote,
  keepHeld,
  localVersionOf,
  endpointBinding,
  findBindingTarget,
  recomputeBoundArrows,
  unbindMovedArrows,
  bringForward,
  bringToFront,
  bumpElement,
  canvasElementSchema,
  expandToGroups,
  getSelectionBounds,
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
  MAX_IMAGES_PER_CANVAS,
  MAX_SCENE_ELEMENTS,
  checkImageDataUri,
  createElement,
  exceedsImageCap,
  imageSlotsLeft,
  nextZIndex,
  placeImages,
  moveLinearPoint,
  snapAngle,
  validStylePatch,
} from "@repo/common";
import type { History, HistoryEntry, LocalVersion, StylePatch } from "@repo/common";
import type { Bounds, CanvasElement, Point, Role, Viewport } from "@repo/common";
import { createStore } from "zustand/vanilla";
import { PASTE_OFFSET_PX } from "../lib/clipboard";
import { finishDraft, isDrawTool, startDraft, updateDraft } from "../lib/draw-tool";
import { MAX_GENERATED_ELEMENTS, insertViewport, placeDiagram } from "../lib/insert-diagram";
import { IMAGE_CAP_REFUSED, imagePlacement, viewCenter } from "../lib/images/insert-images";
import { erasableAlong } from "../lib/eraser";
import { visibleInZOrder } from "../lib/element-props";
import type { MoveOffset } from "../lib/element-props";
import { DEFAULT_FONT_STACK } from "../lib/fonts";
import { applyTextEdit, canHoldText, fitTextElement, newTextElement } from "../lib/text-edit";
import { measureText as konvaMeasureText } from "../lib/text-measure";
import type { MeasureText } from "../lib/text-measure";
import { createThrottle } from "@/shared/lib/throttle";
import type { Throttle } from "@/shared/lib/throttle";
import { sweepCursors } from "../lib/cursor-expiry";
import type {
  Collaborators,
  CursorPatch,
  RemoteCursor,
  RemoteCursors,
  SyncAdapter,
} from "@/shared/sync/sync-adapter";
import { DEFAULT_TOOL, isViewerTool } from "./tools";
import type { Tool } from "./tools";

/** OWNER, EDITOR and guests (null: /draw) edit; a VIEWER is read-only (PRD COL-2). */
export function canEditRole(role: Role | null): boolean {
  return role !== "VIEWER";
}

/** The "View only" hint for a viewer's editing shortcut shows at most this often. */
export const READ_ONLY_HINT_INTERVAL_MS = 3000;

/** Conflict notices (task 4.6, CLAUDE.md rule 18, LLD 8.9). */
export const DELETED_WHILE_EDITING_NOTICE = "Someone else deleted an element you were editing.";
export const DELETED_WHILE_TYPING_NOTICE =
  "Someone else deleted the element you were typing in. Your text was discarded.";
export const UNDO_SKIPPED_NOTICE =
  "Some changes could not be undone because someone else changed them";
export const REDO_SKIPPED_NOTICE =
  "Some changes could not be redone because someone else changed them";

/** A short message for the user from the store; a new `id` shows it again. */
export interface StoreNotice {
  text: string;
  id: number;
}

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
  /** Rectangles only (the rectangle tool). */
  roundness: number | null;
  fontSize: number;
  fontFamily: string;
  textAlign: "left" | "center" | "right";
  /** Arrows only (the arrow tool); null is no head. */
  startArrowhead: "arrow" | "triangle" | null;
  endArrowhead: "arrow" | "triangle" | null;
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
  // Until the user picks heads, arrows get an open end head (LLD 8.4: missing means none).
  startArrowhead: null,
  endArrowhead: "arrow",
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
  /** The canvas container's size in screen px (set by the editor); null until measured. */
  viewSize: ViewSize | null;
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
  /**
   * This user's laser pointer is down (PRD COL-11): sendCursor tells the others, who draw
   * its trail. Set only by the laser tool; never committed, never in history.
   */
  laserActive: boolean;
  /** True after the first hydrate. With `waitForLoad`, commits are ignored until then. */
  loaded: boolean;
  /**
   * Bumped by every local commit (in the same store update), never by remote updates. The
   * signal for work that follows the user's own edits (thumbnails).
   */
  localCommits: number;
  /**
   * The latest notice: a remote delete ended a gesture, undo skipped something, or an
   * image insert or a copy could not do everything (showNotice).
   */
  notice: StoreNotice | null;
  /** Live images allowed on this canvas (store option maxImages; guests get fewer). */
  imageCap: number;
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
   * elements. Elements someone else changed since this user's last local commit of them are
   * skipped, with a notice (LLD 8.9). Ignored during a gesture or an open history group.
   * Returns whether it acted.
   */
  undo(): boolean;
  /** Same with the after-state of the latest undone entry. */
  redo(): boolean;
  /**
   * Remote or batch updates (fed once per animation frame by a FrameBatcher, LLD 8.8): stores
   * the copies `shouldAccept` prefers, as given (no bump, no history, not sent back), in one
   * store update. Called by the WsAdapter's FrameBatcher. Rule 18: copies of elements in
   * activeIds are held back (the merge winner per id) until the gesture lets go of them; a
   * winning remote tombstone applies at once and the gesture lets go of that element.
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
  /** The editor unmounts: drops held-back remote copies and any throttled move commit. */
  dispose(): void;
  /** A viewer tried to edit: shows the "View only" hint (at most every few seconds). */
  noteReadOnly(): void;
  setCollaborators(collaborators: Collaborators): void;
  /** Points replace, null removes. Keeps the same map when nothing changes. */
  updateRemoteCursors(patch: CursorPatch): void;
  clearRemoteCursors(): void;
  /** Marks silent cursors stale and drops faded ones (cursor-expiry.ts). */
  sweepRemoteCursors(now: number): void;
  /**
   * This user's pointer, straight to the adapter (null: left the canvas), with the laser flag
   * while `laserActive`. Nothing else.
   */
  sendCursor(point: Point | null): void;
  /** The laser tool's pointer went down (true) or up (false). Nothing else. */
  setLaserActive(active: boolean): void;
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
  /** The canvas container was measured. View state only: never sent, never in history. */
  setViewSize(size: ViewSize | null): void;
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
  /**
   * AI diagram insert (task 5.6, LLD 5.5 step 7): re-validates the elements (invalid ones are
   * dropped and counted, at most MAX_GENERATED_ELEMENTS), places copies at the view center
   * (placeDiagram) in ONE commit with ONE undo step, selects them, puts the tool back to
   * select and pans (or fits) the view to them outside history. Refused for a viewer, during
   * a gesture, before the first load or before the canvas is measured.
   */
  insertGenerated(source: readonly CanvasElement[]): InsertGeneratedResult;
  /**
   * Whether images can be inserted now, and how many (before any file is read): refused for
   * a viewer, during a gesture, before the first load, or at the image cap.
   */
  canInsertImages(): CanInsertImages;
  /**
   * Image insert (PRD ED-3): checks everything again (the files were read asynchronously),
   * keeps images whose src passes checkImageDataUri, up to the free image slots, places them
   * centered on `center` (scene) or the view center, fitted to the view and cascaded, and
   * commits them as ONE commit with ONE undo step. Selects them, tool back to select.
   */
  insertImages(images: readonly ImageToInsert[], center?: Point | null): InsertImagesResult;
  /** Shows a short message in the notice area (image insert and copy problems). */
  showNotice(text: string): void;
}

/** An image ready for insert: a data URI and its natural size. */
export interface ImageToInsert {
  src: string;
  width: number;
  height: number;
}

export type CanInsertImages =
  { status: "ok"; slots: number } | { status: "readOnly" | "busy" | "notLoaded" | "limit" };

export type InsertImagesStatus =
  "inserted" | "readOnly" | "busy" | "notLoaded" | "limit" | "invalid" | "tooMany";
export interface InsertImagesResult {
  status: InsertImagesStatus;
  /** Images inserted (0 unless inserted). */
  count: number;
  /** Valid images left out because of the image cap. */
  skipped: number;
  /** Images whose src or size was not valid. */
  invalid: number;
}

export type ViewSize = { width: number; height: number };

export type InsertGeneratedStatus =
  "inserted" | "readOnly" | "busy" | "notLoaded" | "empty" | "tooMany";
export interface InsertGeneratedResult {
  status: InsertGeneratedStatus;
  /** Elements inserted (0 unless inserted). */
  count: number;
  /** Elements left out: invalid, or over MAX_GENERATED_ELEMENTS. */
  dropped: number;
}

export type ImportMode = "replace" | "add";
export type ImportResult = "imported" | "busy" | "empty" | "tooMany" | "tooManyImages" | "readOnly";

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
  /** Live images allowed (MAX_IMAGES_PER_CANVAS; the guest editor passes the guest cap). */
  maxImages?: number;
}

export function createEditorStore(adapter: SyncAdapter, storeOptions: EditorStoreOptions = {}) {
  let moveThrottle: Throttle | null = null;
  let lastReadOnlyHint = Number.NEGATIVE_INFINITY;
  /**
   * Rule 18: the latest remote copy (merge winner) held back per active id. Local commits
   * bump above it; when the gesture lets go of the id without committing it, it goes through
   * the normal merge. Not state: holding a copy back never re-renders.
   */
  const held = new Map<string, CanvasElement>();
  /** id -> the copy this user's last local commit produced (undo and redo, LLD 8.9). */
  const lastLocal = new Map<string, LocalVersion>();
  /** The current gesture already showed its "deleted by someone else" notice. */
  let gestureNoticed = false;
  let noticeId = 0;
  const measure = storeOptions.measureText ?? konvaMeasureText;
  const now = storeOptions.now ?? Date.now;

  return createStore<EditorStore>()((set, get) => {
    /** Commits start + total distance for every moved element, if anything changed. */
    const commitMove = (force = false) => {
      const move = get().move;
      if (!move) return;
      const same = move.delta.dx === move.committed.dx && move.delta.dy === move.committed.dy;
      if (same && !force) return;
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

    const notice = (text: string): StoreNotice => ({ text, id: ++noticeId });

    /** Stores remote copies the merge rule prefers, as given; deleted ones leave the selection. */
    const storeRemote = (copies: readonly CanvasElement[]): Partial<EditorState> | null => {
      const { elements, selectedIds } = get();
      let next: Map<string, CanvasElement> | null = null;
      let deselect = false;
      for (const element of copies) {
        if (!shouldAccept((next ?? elements).get(element.id), element)) continue;
        next ??= new Map(elements);
        next.set(element.id, element);
        if (element.isDeleted && selectedIds.has(element.id)) deselect = true;
      }
      if (!next) return null;
      // A remote deletion leaves the selection (for viewers too: they only select).
      const update: Partial<EditorState> = { elements: next };
      const scene = next;
      if (deselect) {
        update.selectedIds = new Set([...selectedIds].filter((id) => !scene.get(id)?.isDeleted));
      }
      // ...and an eraser drag (not in activeIds) drops them too.
      const { erase } = get();
      if (erase && [...erase.ids].some((id) => scene.get(id)?.isDeleted)) {
        update.erase = {
          ...erase,
          ids: new Set([...erase.ids].filter((id) => !scene.get(id)?.isDeleted)),
        };
      }
      return update;
    };

    /**
     * Held copies of ids no longer in activeIds go through the normal merge (a release that
     * did not commit them, a cancel, an arrow that stopped following). Called after every
     * change that shrinks activeIds; the release commit, if any, comes first.
     */
    const releaseHeld = () => {
      const { activeIds } = get();
      if (activeIds.size === 0) gestureNoticed = false;
      const copies: CanvasElement[] = [];
      for (const [id, copy] of held) {
        if (activeIds.has(id)) continue;
        held.delete(id);
        copies.push(copy);
      }
      const update = copies.length > 0 ? storeRemote(copies) : null;
      if (update) set(update);
    };

    /** The open history group without these ids (no undo step for them). */
    const dropFromGroup = (
      group: EditorState["historyGroup"],
      ids: ReadonlySet<string>,
    ): EditorState["historyGroup"] => {
      if (!group?.entry || ids.size === 0) return group;
      const keep = (el: CanvasElement) => !ids.has(el.id);
      return {
        entry: { before: group.entry.before.filter(keep), after: group.entry.after.filter(keep) },
      };
    };

    /**
     * Rule 18, a remote deletion wins over a local gesture: the gesture lets go of these
     * (remotely deleted) ids. Its release never commits them and its undo step leaves them
     * out; a gesture with nothing left ends. One notice per gesture. `scene` has the
     * tombstones applied. Returns the state update (applied by the caller in one set).
     */
    const letGo = (
      ids: ReadonlySet<string>,
      scene: ReadonlyMap<string, CanvasElement>,
    ): Partial<EditorState> => {
      const { move, transform, pointEdit, textEdit, erase } = get();
      const keep = (id: string) => !ids.has(id);
      const keepEl = (el: CanvasElement) => !ids.has(el.id);
      for (const id of ids) held.delete(id);
      const update: Partial<EditorState> = {};
      let activeIds = new Set([...get().activeIds].filter(keep));
      let group = dropFromGroup(get().historyGroup, ids);
      let affected = false;
      let discardedText = false;
      if (move && move.ids.some((id) => ids.has(id))) {
        affected = true;
        const remaining = move.ids.filter(keep);
        if (remaining.length === 0) {
          stopThrottle();
          update.move = null;
          activeIds = new Set();
          // The move opened the group: close it with what is left.
          update.history = group?.entry ? pushEntry(get().history, group.entry) : get().history;
          group = null;
        } else {
          // Arrows bound only to the deleted shapes stop following (and leave activeIds).
          const boundArrowIds = arrowsBoundTo(scene.values(), new Set(remaining));
          update.move = {
            ...move,
            ids: remaining,
            start: new Map([...move.start].filter(([id]) => keep(id))),
            originals: move.originals.filter(keepEl),
            boundArrowIds,
            ...(move.duplicatedIds ? { duplicatedIds: move.duplicatedIds.filter(keep) } : {}),
          };
          activeIds = new Set([...remaining, ...boundArrowIds]);
        }
      } else if (move) {
        update.move = { ...move, boundArrowIds: move.boundArrowIds.filter(keep) };
      }
      if (transform && transform.ids.some((id) => ids.has(id))) {
        affected = true;
        const remaining = transform.ids.filter(keep);
        if (remaining.length === 0) {
          update.transform = null;
          activeIds = new Set();
        } else {
          const boundArrowIds = arrowsBoundTo(scene.values(), new Set(remaining));
          update.transform = {
            ...transform,
            ids: remaining,
            originals: transform.originals.filter(keepEl),
            boundArrowIds,
            preview: transform.preview?.filter(keepEl) ?? null,
          };
          activeIds = new Set([...remaining, ...boundArrowIds]);
        }
      } else if (transform) {
        update.transform = { ...transform, boundArrowIds: transform.boundArrowIds.filter(keep) };
      }
      if (pointEdit && ids.has(pointEdit.id)) {
        affected = true;
        update.pointEdit = null;
        activeIds = new Set();
      }
      if (textEdit && ids.has(textEdit.id)) {
        affected = true;
        discardedText = true;
        update.textEdit = null;
        activeIds = new Set();
      }
      // The eraser only drops them (no notice: the element is gone either way).
      if (erase && [...erase.ids].some((id) => ids.has(id))) {
        update.erase = { ...erase, ids: new Set([...erase.ids].filter(keep)) };
      }
      update.activeIds = activeIds;
      update.historyGroup = group;
      if (affected && (!gestureNoticed || discardedText)) {
        gestureNoticed = true;
        update.notice = notice(
          discardedText ? DELETED_WHILE_TYPING_NOTICE : DELETED_WHILE_EDITING_NOTICE,
        );
      }
      return update;
    };

    /** Commits a closed text edit (endTextEdit). */
    const saveTextEdit = (edit: TextEditState) => {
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
    };

    const busy = () => {
      const { draft, move, transform, pointEdit, textEdit, erase, historyGroup } = get();
      return !!(draft || move || transform || pointEdit || textEdit || erase || historyGroup);
    };

    /** A VIEWER: every action that changes elements does nothing (commit too). */
    const readOnly = () => !get().canEdit;
    /** A viewer may only pick the VIEWER_TOOLS (select, hand, laser). */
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
      result: { history: History; elements: CanvasElement[]; skipped: string[] } | null,
      skippedNotice: string,
    ): boolean => {
      if (!result) return false;
      set({ history: result.history });
      if (result.skipped.length > 0) set({ notice: notice(skippedNotice) });
      // Everything skipped: the entry is dropped and the selection stays.
      if (result.elements.length === 0) return true;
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
      viewSize: null,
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
      laserActive: false,
      loaded: false,
      localCommits: 0,
      notice: null,
      imageCap: storeOptions.maxImages ?? MAX_IMAGES_PER_CANVAS,

      commit: (changed, options) => {
        if (changed.length === 0 || readOnly()) return;
        if (storeOptions.waitForLoad && !get().loaded) return;
        const stored = get().elements;
        const elements = new Map(stored);
        // Rule 18: above the stored copy AND anything held back for it, so the local change
        // wins deterministically instead of by the version tie-break.
        const bumpFrom = (element: CanvasElement, previous: CanvasElement | undefined) => {
          const base = bumpBase(previous, held.get(element.id));
          return base
            ? bumpElement({ ...element, version: base.version, versionNonce: base.versionNonce })
            : element;
        };
        const committed = changed.map((element) => {
          const next = bumpFrom(element, elements.get(element.id));
          elements.set(next.id, next);
          return next;
        });
        // Arrows bound to changed shapes follow them in the SAME commit (LLD 8.6): their
        // versions bump, so they sync with the shapes. Local commits only: remote updates
        // (applyRemoteElements) never run this, they arrive with their arrows already moved
        // by the sender (recomputing would bump versions in a loop). TODO(hardening): two people
        // moving a shape and its arrow at the same moment can leave the arrow detached until the
        // next move (each sender recomputes its own copy; the merge keeps one per element).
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
        for (const element of committed) lastLocal.set(element.id, localVersionOf(element));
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
        busy() || readOnly()
          ? false
          : applyHistoryStep(
              undoHistory(get().history, get().elements, lastLocal),
              UNDO_SKIPPED_NOTICE,
            ),
      redo: () =>
        busy() || readOnly()
          ? false
          : applyHistoryStep(
              redoHistory(get().history, get().elements, lastLocal),
              REDO_SKIPPED_NOTICE,
            ),

      applyRemoteElements: (incoming) => {
        const { elements, activeIds } = get();
        // First the winning tombstones of elements in a gesture: the deletion wins, so the
        // gesture lets go of them before the rest is sorted (an arrow bound only to a deleted
        // moving shape stops following it within the same batch).
        const deleted = new Set<string>();
        for (const element of incoming) {
          const action = classifyRemote(
            elements.get(element.id),
            element,
            activeIds.has(element.id),
          );
          if (action === "deleteWins") deleted.add(element.id);
        }
        let gesture: Partial<EditorState> = {};
        let active: ReadonlySet<string> = activeIds;
        if (deleted.size > 0) {
          const scene = new Map(elements);
          for (const element of incoming)
            if (deleted.has(element.id)) scene.set(element.id, element);
          gesture = letGo(deleted, scene);
          active = gesture.activeIds ?? activeIds;
        }
        const apply: CanvasElement[] = [];
        for (const element of incoming) {
          const action = classifyRemote(elements.get(element.id), element, active.has(element.id));
          if (action === "hold") held.set(element.id, keepHeld(held.get(element.id), element));
          else if (action !== "ignore") apply.push(element);
        }
        const update = storeRemote(apply);
        if (update || deleted.size > 0) set({ ...gesture, ...update });
        // Arrows that stopped following a deleted shape: their earlier held copies apply now.
        if (deleted.size > 0) releaseHeld();
      },
      hydrate: (loaded) =>
        set({ elements: new Map(loaded.map((el) => [el.id, el])), loaded: true }),
      replaceElements: (server) => {
        held.clear(); // The server copy replaces everything, held-back copies included.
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
        held.clear();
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
      dispose: () => {
        stopThrottle();
        held.clear();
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
      sendCursor: (point) => adapter.sendCursor?.(point, point !== null && get().laserActive),
      setLaserActive: (active) => {
        if (get().laserActive !== active) set({ laserActive: active });
      },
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
          // Refused before the history group opens: there is no move to clean up.
          if (exceedsImageCap(elements.values(), moving, get().imageCap)) {
            get().showNotice(IMAGE_CAP_REFUSED);
            return;
          }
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
        const move = get().move;
        if (!move) return;
        stopThrottle();
        // The release wins over what the gesture held back (rule 18), also when the last
        // throttled commit already has this delta: commit again, above the held version.
        const { elements } = get();
        const heldWins = [...move.ids, ...move.boundArrowIds].some((id) => {
          const copy = held.get(id);
          return !!copy && shouldAccept(elements.get(id), copy);
        });
        commitMove(move.committedAny && heldWins);
        set({ move: null, activeIds: new Set() });
        get().endHistoryGroup();
        releaseHeld();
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
          releaseHeld();
          return;
        }
        // Held copies of the moved elements: the cancelled move gives way to them (rule 18).
        const heldCopies = new Map<string, CanvasElement>();
        for (const id of move.ids) {
          const copy = held.get(id);
          if (copy) heldCopies.set(id, copy);
          held.delete(id);
        }
        set({ move: null, activeIds: new Set() });
        // Those that still win the merge apply as given (nothing of mine beat them)...
        const stored = get().elements;
        const winners = new Set(
          [...heldCopies.values()].filter((copy) => shouldAccept(stored.get(copy.id), copy)),
        );
        const applied = storeRemote([...winners]);
        if (applied) set(applied);
        if (move.committedAny) {
          const { elements } = get();
          const reverted: CanvasElement[] = [];
          for (const id of move.ids) {
            const element = elements.get(id);
            const start = move.start.get(id);
            const copy = heldCopies.get(id);
            if (!element || element.isDeleted || !start || (copy && winners.has(copy))) continue;
            // ...the others were beaten by my throttled commits: their content comes back
            // as a new version, instead of my start position.
            reverted.push(copy ? { ...copy } : { ...element, x: start.x, y: start.y });
          }
          get().commit(reverted, { history: true });
        }
        // No undo step for what the held copies decided (undo would overwrite them); the rest
        // is back where it started, so the merged entry changes nothing and is dropped.
        set({ historyGroup: dropFromGroup(get().historyGroup, new Set(heldCopies.keys())) });
        get().endHistoryGroup();
        releaseHeld();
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
        // The nodes may still include elements a remote deletion took out of the transform.
        const ids = new Set(transform.ids);
        const { elements } = get();
        const live = updated.filter((el) => ids.has(el.id) && !elements.get(el.id)?.isDeleted);
        const changed = unbindMovedArrows(live, ids);
        if (changed.length > 0) get().commit(changed, { history: true });
        set({ transform: null, activeIds: new Set() });
        releaseHeld();
      },
      cancelTransform: () => {
        set({ transform: null, activeIds: new Set() });
        releaseHeld();
      },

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
        releaseHeld();
      },
      cancelPointEdit: () => {
        set({ pointEdit: null, activeIds: new Set() });
        releaseHeld();
      },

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
        if (!readOnly()) saveTextEdit(edit);
        releaseHeld(); // After the save: it bumps above a held copy, or the copy applies.
      },
      setViewport: (viewport) => set({ viewport }),
      setViewSize: (viewSize) => set({ viewSize }),
      setSelectedIds: (selectedIds) => set({ selectedIds }),
      setDraft: (draft) => set({ draft }),
      setActiveIds: (activeIds) => {
        set({ activeIds });
        releaseHeld();
      },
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
        if (exceedsImageCap(get().elements.values(), pasted, get().imageCap)) {
          get().showNotice(IMAGE_CAP_REFUSED);
          return false;
        }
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
        const staying = mode === "add" ? live : [];
        if (exceedsImageCap(staying, pasted, get().imageCap)) return "tooManyImages";
        const removed = mode === "replace" ? live.map((el) => ({ ...el, isDeleted: true })) : [];
        get().commit([...removed, ...pasted], { history: true });
        set({
          selectedIds: new Set(mode === "add" ? pasted.map((el) => el.id) : []),
          tool: DEFAULT_TOOL,
          toolLocked: false,
        });
        return "imported";
      },
      insertGenerated: (source) => {
        const refused = (status: InsertGeneratedStatus, dropped = 0) => ({
          status,
          count: 0,
          dropped,
        });
        if (readOnly()) return refused("readOnly");
        if (busy()) return refused("busy");
        const { elements, viewport, viewSize, loaded } = get();
        if (storeOptions.waitForLoad && !loaded) return refused("notLoaded");
        if (!viewSize || viewSize.width <= 0 || viewSize.height <= 0) return refused("notLoaded");
        // The server validated them already; this is defense in depth (untrusted input).
        const valid = source.flatMap((el) => {
          const parsed = canvasElementSchema.safeParse(el);
          return parsed.success ? [parsed.data] : [];
        });
        const kept = valid.sort((a, b) => a.zIndex - b.zIndex).slice(0, MAX_GENERATED_ELEMENTS);
        const dropped = source.length - kept.length;
        const placed = placeDiagram(kept, viewport, viewSize, elements.values());
        if (placed.length === 0) return refused("empty", dropped);
        const live = [...elements.values()].filter((el) => !el.isDeleted).length;
        if (live + placed.length > MAX_SCENE_ELEMENTS) return refused("tooMany", dropped);
        get().commit(placed, { history: true });
        const bounds = getSelectionBounds(placed);
        set({
          selectedIds: new Set(placed.map((el) => el.id)),
          tool: DEFAULT_TOOL,
          toolLocked: false,
          ...(bounds ? { viewport: insertViewport(bounds, viewport, viewSize) } : {}),
        });
        return { status: "inserted", count: placed.length, dropped };
      },

      canInsertImages: () => {
        if (readOnly()) return { status: "readOnly" };
        if (busy()) return { status: "busy" };
        const { elements, loaded, viewSize, imageCap } = get();
        if ((storeOptions.waitForLoad && !loaded) || !viewSize) return { status: "notLoaded" };
        const slots = imageSlotsLeft(elements.values(), imageCap);
        return slots > 0 ? { status: "ok", slots } : { status: "limit" };
      },

      insertImages: (images, center = null) => {
        const refused = (status: InsertImagesStatus, skipped = 0, invalid = 0) => ({
          status,
          count: 0,
          skipped,
          invalid,
        });
        if (readOnly()) return refused("readOnly");
        if (busy()) return refused("busy");
        const { elements, viewport, viewSize, loaded, imageCap } = get();
        if (storeOptions.waitForLoad && !loaded) return refused("notLoaded");
        if (!viewSize || viewSize.width <= 0 || viewSize.height <= 0) return refused("notLoaded");
        const valid = images.filter(
          (image) =>
            checkImageDataUri(image.src).ok &&
            Number.isFinite(image.width) &&
            Number.isFinite(image.height) &&
            image.width > 0 &&
            image.height > 0,
        );
        const invalid = images.length - valid.length;
        if (valid.length === 0) return refused("invalid", 0, invalid);
        const kept = valid.slice(0, imageSlotsLeft(elements.values(), imageCap));
        const skipped = valid.length - kept.length;
        if (kept.length === 0) return refused("limit", skipped, invalid);
        const live = [...elements.values()].filter((el) => !el.isDeleted).length;
        if (live + kept.length > MAX_SCENE_ELEMENTS) return refused("tooMany", skipped, invalid);

        const at = center ?? viewCenter(viewport, viewSize);
        const boxes = placeImages(kept, at, imagePlacement(viewport, viewSize));
        const zIndex = nextZIndex(elements.values());
        const created = kept.flatMap((image, i) => {
          const box = boxes[i];
          if (!box) return [];
          // No stroke: images draw none, so their render bounds are exactly the box.
          return [
            createElement({
              type: "image",
              ...box,
              src: image.src,
              strokeWidth: 0,
              zIndex: zIndex + i,
            }),
          ];
        });
        get().commit(created, { history: true });
        set({
          selectedIds: new Set(created.map((el) => el.id)),
          tool: DEFAULT_TOOL,
          toolLocked: false,
        });
        return { status: "inserted", count: created.length, skipped, invalid };
      },

      showNotice: (text) => set({ notice: notice(text) }),
    };
  });
}

export type EditorStoreApi = ReturnType<typeof createEditorStore>;
