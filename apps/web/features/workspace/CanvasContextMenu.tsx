"use client";

import { screenToScene } from "@repo/common";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { RefObject } from "react";
import {
  canGroup,
  canUngroup,
  clipboardMemoryFor,
  contextMenuBlocked,
  contextMenuKind,
  copyToClipboard,
  cutToClipboard,
  isModalOpen,
  pasteFromClipboard,
  shortcutKeysFor,
  startsOnOverlay,
  toContainerPoint,
  useEditorStore,
  useEditorStoreApi,
} from "@/features/editor";
import type { ShortcutAction } from "@/features/editor";
import { ExportDialog } from "@/features/export";
import { Menu } from "@/shared/ui/Menu";
import { CONTEXT_ACTIONS, contextMenuEntries } from "./context-menu-entries";
import type { ContextAction, ContextMenuKind } from "./context-menu-entries";

/** The shortcut each entry shows (SHORTCUTS is the one place the keys are written). */
const SHORTCUT_OF: Record<ContextAction, ShortcutAction> = {
  copy: { type: "clipboard", op: "copy" },
  cut: { type: "clipboard", op: "cut" },
  paste: { type: "clipboard", op: "paste" },
  duplicate: { type: "duplicate" },
  delete: { type: "delete" },
  group: { type: "group" },
  ungroup: { type: "ungroup" },
  front: { type: "order", placement: "front" },
  forward: { type: "order", placement: "forward" },
  backward: { type: "order", placement: "backward" },
  back: { type: "order", placement: "back" },
};

interface OpenMenu {
  /** Where the right-click happened (viewport px). */
  x: number;
  y: number;
  kind: ContextMenuKind;
}

/**
 * The canvas context menu (PRD ED-7 menu, UI task U6.7), built on the Menu primitive in point
 * mode. A sibling of the canvas container, never inside it. Right-click is still ignored by
 * every tool (it never selects or starts a draft or a box): this only listens for the
 * `contextmenu` event on the container, and opens a menu for the selection when the click is
 * over a selected element, else the canvas menu. It does nothing while a gesture or an edit is
 * running or while the primary button is held. The text editor and overlay UI keep the
 * browser's own menu. Every entry calls the action the shortcut or button already calls.
 */
export function CanvasContextMenu({
  containerRef,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
}) {
  const store = useEditorStoreApi();
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onContextMenu = (event: MouseEvent) => {
      // The text editor and the overlay controls keep the browser's menu (spell check, copy).
      if (startsOnOverlay(event.target)) {
        setMenu(null);
        return;
      }
      event.preventDefault();
      const state = store.getState();
      if (contextMenuBlocked({ busy: state.isBusy(), buttons: event.buttons })) {
        setMenu(null);
        return;
      }
      const point = screenToScene(
        toContainerPoint(event, container.getBoundingClientRect()),
        state.viewport,
      );
      const kind = contextMenuKind({
        elements: state.elements,
        selectedIds: state.selectedIds,
        point,
        scale: state.viewport.scale,
      });
      setMenu({ x: event.clientX, y: event.clientY, kind });
    };
    container.addEventListener("contextmenu", onContextMenu);
    return () => container.removeEventListener("contextmenu", onContextMenu);
  }, [containerRef, store]);

  const close = useCallback(() => setMenu(null), []);
  const openExport = useCallback(() => {
    // Text being typed is saved first, so it is exported (the same as the main menu).
    store.getState().endTextEdit();
    setExportOpen(true);
  }, [store]);

  return (
    <>
      {menu && <ContextMenuView menu={menu} onClose={close} onExport={openExport} />}
      {exportOpen && <ExportDialog onClose={() => setExportOpen(false)} />}
    </>
  );
}

/** Mounted only while the menu is open, so the store subscriptions cost nothing otherwise. */
function ContextMenuView({
  menu,
  onClose,
  onExport,
}: {
  menu: OpenMenu;
  onClose: () => void;
  onExport: () => void;
}) {
  const store = useEditorStoreApi();
  const canEdit = useEditorStore((state) => state.canEdit);
  const busy = useEditorStore((state) => state.isBusy());
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const elements = useEditorStore((state) => state.elements);
  useCloseOnViewportChange(onClose);

  const shortcuts = useMemo(() => {
    const keys = {} as Record<ContextAction, readonly string[]>;
    for (const id of CONTEXT_ACTIONS) keys[id] = shortcutKeysFor(SHORTCUT_OF[id]);
    return keys;
  }, []);

  const actions = useMemo(() => {
    const state = () => store.getState();
    const memory = clipboardMemoryFor(store);
    const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
    return {
      copy: () => void copyToClipboard(store, memory, clipboard),
      cut: () => void cutToClipboard(store, memory, clipboard),
      paste: () => void pasteFromClipboard(store, memory, clipboard),
      duplicate: () => void state().duplicateSelected(),
      // The same refusal as the style panel's Delete button and the shortcut.
      delete: () => {
        if (!state().isBusy()) state().deleteSelected();
      },
      group: () => void state().groupSelected(),
      ungroup: () => void state().ungroupSelected(),
      front: () => void state().reorderSelected("front"),
      forward: () => void state().reorderSelected("forward"),
      backward: () => void state().reorderSelected("backward"),
      back: () => void state().reorderSelected("back"),
      exportImage: onExport,
    };
  }, [store, onExport]);

  const items = contextMenuEntries({
    kind: menu.kind,
    canEdit,
    canGroup: canGroup(selectedIds, elements),
    canUngroup: canUngroup(selectedIds, elements),
    busy,
    shortcuts,
    actions,
  });

  return (
    <Menu
      label={menu.kind === "selection" ? "Selection menu" : "Canvas menu"}
      at={{ x: menu.x, y: menu.y }}
      onClose={onClose}
      items={items}
    />
  );
}

/**
 * Closes the open menu on a wheel (pan or zoom), when the window loses focus, on resize and
 * when a modal dialog opens. A press outside, Escape and Tab are the Menu's own.
 */
function useCloseOnViewportChange(close: () => void): void {
  useEffect(() => {
    const onModal = new MutationObserver(() => {
      if (isModalOpen()) close();
    });
    onModal.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("wheel", close, { capture: true, passive: true });
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      onModal.disconnect();
      window.removeEventListener("wheel", close, { capture: true });
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, [close]);
}
