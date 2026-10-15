import { bumpElement } from "@repo/common";
import type { CanvasElement, Point, Viewport } from "@repo/common";
import { createStore } from "zustand/vanilla";
import { finishDraft, isDrawTool, startDraft, updateDraft } from "../canvas/draw-tool";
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

export const DEFAULT_STYLE: CurrentStyle = {
  strokeColor: "#1e1e1e",
  fillColor: "transparent",
  strokeWidth: 2,
  strokeStyle: "solid",
  opacity: 100,
  roundness: null,
  fontSize: 20,
  fontFamily: "Inter, system-ui, sans-serif",
  textAlign: "left",
};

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
  setViewport(viewport: Viewport): void;
  setSelectedIds(ids: Set<string>): void;
  setDraft(draft: CanvasElement | null): void;
  setActiveIds(ids: Set<string>): void;
  setCurrentStyle(style: Partial<CurrentStyle>): void;
}

export type EditorStore = EditorState & EditorActions;

export function createEditorStore(adapter: SyncAdapter) {
  return createStore<EditorStore>()((set, get) => ({
    elements: new Map(),
    selectedIds: new Set(),
    tool: DEFAULT_TOOL,
    toolLocked: false,
    viewport: { x: 0, y: 0, scale: 1 },
    draft: null,
    draftOrigin: null,
    activeIds: new Set(),
    currentStyle: DEFAULT_STYLE,

    commit: (changed) => {
      if (changed.length === 0) return;
      const elements = new Map(get().elements);
      const committed = changed.map((element) => {
        const stored = elements.get(element.id);
        const next = stored
          ? bumpElement({ ...element, version: stored.version, versionNonce: stored.versionNonce })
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
    resetTool: () => set({ tool: DEFAULT_TOOL, toolLocked: false, draft: null, draftOrigin: null }),

    beginDraft: (point) => {
      const { tool, currentStyle, elements } = get();
      if (!isDrawTool(tool)) return;
      set({ draft: startDraft(tool, point, currentStyle, elements.values()), draftOrigin: point });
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
    setViewport: (viewport) => set({ viewport }),
    setSelectedIds: (selectedIds) => set({ selectedIds }),
    setDraft: (draft) => set({ draft }),
    setActiveIds: (activeIds) => set({ activeIds }),
    setCurrentStyle: (style) => set({ currentStyle: { ...get().currentStyle, ...style } }),
  }));
}

export type EditorStoreApi = ReturnType<typeof createEditorStore>;
