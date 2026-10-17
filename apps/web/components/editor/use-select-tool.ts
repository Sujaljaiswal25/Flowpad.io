"use client";

import { expandToGroups, screenToScene } from "@repo/common";
import type { Point } from "@repo/common";
import { useEffect, useState } from "react";
import type { RefObject } from "react";
import type { MoveOffset } from "../../lib/canvas/element-props";
import { createFrameCoalescer } from "../../lib/canvas/frame-coalescer";
import { sceneOrder } from "../../lib/canvas/scene-selectors";
import { toContainerPoint } from "../../lib/canvas/pointer";
import {
  boundsFromPoints,
  idsInBox,
  selectionAfterPointerDown,
  selectionAfterRelease,
  topmostHit,
} from "../../lib/canvas/selection";
import { useEditorStoreApi } from "../../lib/store/editor-store-context";
import { isOverHandle } from "./handle-guard";
import { UI_OVERLAY_ATTRIBUTE, startsOnOverlay } from "./use-draw-tool";
import { AltGuard } from "../../lib/canvas/alt-guard";
import { isTypingTarget } from "../../lib/canvas/shortcuts";
import type Konva from "konva";

const PRIMARY_BUTTON = 0;
/** A press must travel this far on screen before it becomes a move. */
const MOVE_THRESHOLD_PX = 3;

type Gesture =
  | {
      kind: "press";
      pointerId: number;
      startClient: Point;
      startScene: Point;
      /** The hit element and the rest of its group. */
      hitUnit: string[];
      shift: boolean;
      canDrag: boolean;
      moving: boolean;
      /** Alt (Option) was held at pointerdown: the drag moves duplicates (PRD ED-7). */
      altDuplicate: boolean;
    }
  | { kind: "box"; pointerId: number; startScene: Point; base: Set<string> };

/**
 * Select tool (LLD 8.5 items 3 and 4): click and Shift-click selection, box selection and
 * moving the selection. Positions are container-relative, converted with screenToScene.
 * Alt-drag (Alt checked at pointerdown) moves duplicates instead. Returns whether the pointer
 * hovers a selectable element and whether Alt is held (for the cursor).
 */
export function useSelectTool(
  containerRef: RefObject<HTMLElement | null>,
  stageRef: RefObject<Konva.Stage | null>,
): {
  hovering: boolean;
  altHeld: boolean;
} {
  const store = useEditorStoreApi();
  const [hovering, setHovering] = useState(false);
  const [altHeld, setAltHeld] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let gesture: Gesture | null = null;
    let hoverFrame: number | null = null;
    // Move updates reach the store at most once per animation frame (LLD 8.8).
    const moveUpdates = createFrameCoalescer<MoveOffset>((delta) =>
      store.getState().updateMove(delta),
    );
    let lastHover: { clientX: number; clientY: number } | null = null;
    const altGuard = new AltGuard();

    const scenePoint = (event: { clientX: number; clientY: number }): Point =>
      screenToScene(
        toContainerPoint(event, container.getBoundingClientRect()),
        store.getState().viewport,
      );

    const overHandle = (event: { clientX: number; clientY: number }) =>
      isOverHandle(stageRef.current, toContainerPoint(event, container.getBoundingClientRect()));

    const hitAt = (point: Point): string | null => {
      const { elements, viewport } = store.getState();
      return topmostHit(sceneOrder(elements), point, viewport.scale);
    };

    const release = () => {
      moveUpdates.cancel();
      if (gesture && container.hasPointerCapture(gesture.pointerId)) {
        container.releasePointerCapture(gesture.pointerId);
      }
      gesture = null;
    };

    /** pointerup, pointercancel and blur all finish normally. */
    const finish = (event?: PointerEvent) => {
      if (!gesture) return;
      const state = store.getState();
      if (gesture.kind === "press") {
        if (gesture.moving) {
          moveUpdates.flush(); // the last position first
          state.endMove();
        } else if (event?.type === "pointerup") {
          const next = selectionAfterRelease(
            state.selectedIds,
            gesture.hitUnit,
            gesture.shift,
            false,
          );
          if (next) state.setSelection(next);
        }
      } else {
        state.setSelectionBox(null);
      }
      release();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== PRIMARY_BUTTON || gesture) return;
      if (startsOnOverlay(event.target)) return;
      if (overHandle(event)) return; // Transformer anchor or endpoint handle: Konva's.
      const state = store.getState();
      if (state.tool !== "selection") return;
      event.preventDefault();
      container.setPointerCapture(event.pointerId);
      const point = scenePoint(event);
      const hitId = hitAt(point);

      if (hitId) {
        // Clicking a grouped element selects its whole (outermost) group.
        const hitUnit = [...expandToGroups([hitId], state.elements)];
        const { selected, canDrag } = selectionAfterPointerDown(
          state.selectedIds,
          hitUnit,
          event.shiftKey,
        );
        state.setSelection(selected);
        gesture = {
          kind: "press",
          pointerId: event.pointerId,
          startClient: { x: event.clientX, y: event.clientY },
          startScene: point,
          hitUnit,
          shift: event.shiftKey,
          canDrag,
          moving: false,
          altDuplicate: event.altKey,
        };
        return;
      }

      if (!event.shiftKey) state.clearSelection();
      gesture = {
        kind: "box",
        pointerId: event.pointerId,
        startScene: point,
        base: event.shiftKey ? new Set(state.selectedIds) : new Set(),
      };
    };

    const updateHover = () => {
      hoverFrame = null;
      if (!lastHover || gesture || store.getState().tool !== "selection" || overHandle(lastHover)) {
        setHovering(false);
        return;
      }
      setHovering(hitAt(scenePoint(lastHover)) !== null);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!gesture) {
        // Hover cursor: at most one hit test per animation frame.
        lastHover = { clientX: event.clientX, clientY: event.clientY };
        setAltHeld(event.altKey);
        if (hoverFrame === null) hoverFrame = requestAnimationFrame(updateHover);
        return;
      }
      if (event.pointerId !== gesture.pointerId) return;
      const state = store.getState();
      const point = scenePoint(event);

      if (gesture.kind === "box") {
        const box = boundsFromPoints(gesture.startScene, point);
        state.setSelectionBox(box);
        const ids = new Set(gesture.base);
        for (const id of expandToGroups(idsInBox(state.elements.values(), box), state.elements)) {
          ids.add(id);
        }
        state.setSelection(ids);
        return;
      }

      if (!gesture.canDrag) return;
      if (!gesture.moving) {
        const distance = Math.hypot(
          event.clientX - gesture.startClient.x,
          event.clientY - gesture.startClient.y,
        );
        if (distance < MOVE_THRESHOLD_PX) return;
        state.beginMove([...state.selectedIds], { duplicate: gesture.altDuplicate });
        gesture.moving = true;
      }
      // Always the total distance from the start point, so positions never drift.
      moveUpdates.push({ dx: point.x - gesture.startScene.x, dy: point.y - gesture.startScene.y });
    };

    const onPointerUp = (event: PointerEvent) => {
      // A release that ends a Transformer or handle drag belongs to Konva.
      if (!gesture && overHandle(event)) return;
      if (gesture && event.pointerId === gesture.pointerId) finish(event);
    };
    const onPointerCancel = (event: PointerEvent) => {
      if (gesture && event.pointerId === gesture.pointerId) finish(event);
    };
    const onBlur = () => {
      finish();
      altGuard.blur();
      setAltHeld(false);
    };

    // Any pointer-down anywhere: Alt on the canvas (select tool) arms the Alt guard, a
    // pointer-down without Alt clears it.
    const onAnyPointerDown = (event: PointerEvent) => {
      const onCanvas =
        event.target instanceof Node &&
        container.contains(event.target) &&
        !startsOnOverlay(event.target) &&
        store.getState().tool === "selection";
      altGuard.pointerDown({ altKey: event.altKey, onCanvas });
    };

    // While Alt is used by a canvas gesture, cancel the Alt keydown and the next Alt keyup so
    // a lone Alt release does not focus the browser menu (Windows, Linux).
    const onAltKey = (event: KeyboardEvent) => {
      if (event.key !== "Alt") return;
      const active = document.activeElement;
      const focusInField =
        isTypingTarget(active) ||
        (active instanceof Element && active.closest(`[${UI_OVERLAY_ATTRIBUTE}]`) !== null);
      if (altGuard.shouldPrevent(event.type === "keydown" ? "keydown" : "keyup", focusInField)) {
        event.preventDefault();
      }
      setAltHeld(event.type === "keydown");
    };

    // Escape is handled by the shortcut hook (it reverts a move or clears the box); here we
    // only drop the pointer gesture.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && gesture) {
        if (gesture.kind === "box") store.getState().setSelectionBox(null);
        release();
      }
    };

    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerup", onPointerUp);
    container.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onAnyPointerDown, { capture: true });
    window.addEventListener("keydown", onAltKey);
    window.addEventListener("keyup", onAltKey);
    return () => {
      window.removeEventListener("pointerdown", onAnyPointerDown, { capture: true });
      window.removeEventListener("keydown", onAltKey);
      window.removeEventListener("keyup", onAltKey);
      if (hoverFrame !== null) cancelAnimationFrame(hoverFrame);
      moveUpdates.cancel();
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [containerRef, stageRef, store]);

  return { hovering, altHeld };
}
