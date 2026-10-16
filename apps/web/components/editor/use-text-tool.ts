"use client";

import { screenToScene } from "@repo/common";
import type { Point } from "@repo/common";
import { useEffect } from "react";
import type { RefObject } from "react";
import { visibleInZOrder } from "../../lib/canvas/element-props";
import { toContainerPoint } from "../../lib/canvas/pointer";
import { canHoldText, textEditHit } from "../../lib/canvas/text-edit";
import { useEditorStoreApi } from "../../lib/store/editor-store-context";
import { isOverHandle } from "./handle-guard";
import { startsOnOverlay } from "./use-draw-tool";
import type Konva from "konva";

const PRIMARY_BUTTON = 0;
const MIDDLE_BUTTON = 1;

/** Marks the text editing textarea (it is also a UI overlay, so no tool reacts to it). */
export const TEXT_EDITOR_ATTRIBUTE = "data-text-editor";

/**
 * Opening and saving text edits (LLD 8.7, PRD ED-14):
 * - Text tool (T): a click edits the element under it (the inside of a shape counts) or
 *   creates a new text there.
 * - Select tool: a double-click edits the element under it the same way, or creates a new
 *   text on empty canvas. Elements that cannot hold text (lines) do nothing.
 * - While editing, a pointer-down on the canvas outside the textarea saves the edit and does
 *   nothing else. The middle button still pans (the textarea keeps focus), and the wheel
 *   still pans and zooms.
 * - pagehide and the tab becoming hidden save an open edit (before the adapter flushes).
 */
export function useTextTool(
  containerRef: RefObject<HTMLElement | null>,
  stageRef: RefObject<Konva.Stage | null>,
): void {
  const store = useEditorStoreApi();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scenePoint = (event: { clientX: number; clientY: number }): Point =>
      screenToScene(
        toContainerPoint(event, container.getBoundingClientRect()),
        store.getState().viewport,
      );

    const overHandle = (event: { clientX: number; clientY: number }) =>
      isOverHandle(stageRef.current, toContainerPoint(event, container.getBoundingClientRect()));

    /**
     * Edits the element under the pointer. Otherwise creates text when nothing is there, or
     * (text tool) when the element there cannot hold text.
     */
    const openAt = (event: MouseEvent, createOverOthers: boolean) => {
      const state = store.getState();
      const point = scenePoint(event);
      const hit = textEditHit(visibleInZOrder(state.elements), point, state.viewport.scale);
      if (hit && canHoldText(hit)) state.editText(hit.id);
      else if (!hit || createOverOthers) state.createText(point);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== PRIMARY_BUTTON || startsOnOverlay(event.target)) return;
      const state = store.getState();
      if (state.tool !== "text" || state.textEdit || overHandle(event)) return;
      // No focus change: the textarea focuses itself when it opens.
      event.preventDefault();
      openAt(event, true);
    };

    const onDoubleClick = (event: MouseEvent) => {
      if (event.button !== PRIMARY_BUTTON || startsOnOverlay(event.target)) return;
      const state = store.getState();
      if (state.tool !== "selection" || state.textEdit || overHandle(event)) return;
      openAt(event, false);
    };

    // Runs before every tool (window, capture phase).
    const onAnyPointerDown = (event: PointerEvent) => {
      if (!store.getState().textEdit) return;
      const target = event.target;
      if (!(target instanceof Node) || !container.contains(target)) return;
      if (target instanceof Element && target.closest(`[${TEXT_EDITOR_ATTRIBUTE}]`)) return;
      if (event.button === MIDDLE_BUTTON) return; // Pan; usePan keeps the textarea focused.
      event.preventDefault();
      event.stopPropagation();
      store.getState().endTextEdit();
    };

    // Capture phase on window, so these run before the adapter's own pagehide and
    // visibilitychange listeners flush the scene.
    const saveOpenEdit = () => store.getState().endTextEdit();
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") saveOpenEdit();
    };

    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("dblclick", onDoubleClick);
    window.addEventListener("pointerdown", onAnyPointerDown, { capture: true });
    window.addEventListener("pagehide", saveOpenEdit, { capture: true });
    window.addEventListener("visibilitychange", onVisibilityChange, { capture: true });
    return () => {
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("dblclick", onDoubleClick);
      window.removeEventListener("pointerdown", onAnyPointerDown, { capture: true });
      window.removeEventListener("pagehide", saveOpenEdit, { capture: true });
      window.removeEventListener("visibilitychange", onVisibilityChange, { capture: true });
    };
  }, [containerRef, stageRef, store]);
}
