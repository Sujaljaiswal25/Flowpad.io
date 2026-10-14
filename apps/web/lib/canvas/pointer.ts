import type { Point } from "@repo/common";

/**
 * Pointer position relative to the canvas container (pass container.getBoundingClientRect()).
 * Stage and viewport coordinates are container-relative, not page- or window-relative.
 */
export function toContainerPoint(
  event: { clientX: number; clientY: number },
  rect: { left: number; top: number },
): Point {
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}
