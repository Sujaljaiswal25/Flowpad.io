import { zoomAtPoint } from "@repo/common";
import type { Point, Viewport } from "@repo/common";

// Wheel handling (LLD 8.3): Ctrl or Cmd + wheel zooms around the pointer (trackpad pinch
// arrives this way too), a plain wheel pans, Shift + wheel pans horizontally.

export interface WheelInput {
  deltaX: number;
  deltaY: number;
  /** 0 = pixels, 1 = lines, 2 = pages (WheelEvent.deltaMode). */
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

const LINE_HEIGHT_PX = 16;
const PAGE_HEIGHT_PX = 800;
// One mouse notch (deltaY 100) zooms by e^0.2, about 1.22x.
const ZOOM_SENSITIVITY = 0.002;
const MAX_ZOOM_DELTA = 100;

function toPixels(delta: number, deltaMode: number): number {
  if (deltaMode === 1) return delta * LINE_HEIGHT_PX;
  if (deltaMode === 2) return delta * PAGE_HEIGHT_PX;
  return delta;
}

/** `pointer` must be container-relative (see toContainerPoint). */
export function wheelToViewport(viewport: Viewport, wheel: WheelInput, pointer: Point): Viewport {
  const dx = toPixels(wheel.deltaX, wheel.deltaMode);
  const dy = toPixels(wheel.deltaY, wheel.deltaMode);

  if (wheel.ctrlKey || wheel.metaKey) {
    const delta = Math.max(-MAX_ZOOM_DELTA, Math.min(MAX_ZOOM_DELTA, dy));
    return zoomAtPoint(viewport, pointer, viewport.scale * Math.exp(-delta * ZOOM_SENSITIVITY));
  }

  // Most mice only send deltaY; with Shift it means horizontal scrolling.
  const horizontal = wheel.shiftKey && dx === 0 ? dy : dx;
  const vertical = wheel.shiftKey && dx === 0 ? 0 : dy;
  return { ...viewport, x: viewport.x - horizontal, y: viewport.y - vertical };
}
