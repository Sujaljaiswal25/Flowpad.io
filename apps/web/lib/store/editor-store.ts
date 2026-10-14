import { bumpElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { createStore } from "zustand/vanilla";
import type { SyncAdapter } from "../sync/sync-adapter";
import { DEFAULT_TOOL } from "./tools";
import type { Tool } from "./tools";

// Editor state (LLD 7.2). Element data is the single source of truth; Konva nodes are
// derived from it. Every element change goes through commit().

export interface Viewport {
  x: number;
  y: number;
  scale: number;
}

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
  viewport: Viewport;
  /** The element being drawn, not committed yet. */
  draft: CanvasElement | null;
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
    viewport: { x: 0, y: 0, scale: 1 },
    draft: null,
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
    setViewport: (viewport) => set({ viewport }),
    setSelectedIds: (selectedIds) => set({ selectedIds }),
    setDraft: (draft) => set({ draft }),
    setActiveIds: (activeIds) => set({ activeIds }),
    setCurrentStyle: (style) => set({ currentStyle: { ...get().currentStyle, ...style } }),
  }));
}

export type EditorStoreApi = ReturnType<typeof createEditorStore>;
