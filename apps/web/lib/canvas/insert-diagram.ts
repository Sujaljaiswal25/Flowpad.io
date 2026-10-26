import { MIN_ZOOM, pasteElements } from "@repo/common";
import type { Bounds, CanvasElement, Viewport } from "@repo/common";
import { addOffset } from "../export/import-scene";

// Placing an AI-generated diagram (task 5.6, LLD 5.5 step 7).

type Size = { width: number; height: number };

/** At most this many generated elements are inserted (the server sends far fewer). */
export const MAX_GENERATED_ELEMENTS = 1000;
/** Free screen space kept around a diagram that has to be fitted. */
export const INSERT_MARGIN_PX = 40;
/** Fitting a diagram never zooms in past 100%. */
const MAX_FIT_ZOOM = 1;

/**
 * Copies of the diagram centered on the view (scene coordinates), via pasteElements: new
 * ids, version 1, stacked above `existing`, bindings following the new ids. Shapes and
 * arrows move by the same offset, so the bound arrows still sit on their anchors.
 */
export function placeDiagram(
  elements: readonly CanvasElement[],
  viewport: Viewport,
  size: Size,
  existing: Iterable<CanvasElement>,
): CanvasElement[] {
  return pasteElements(elements, addOffset(elements, viewport, size), existing);
}

/**
 * The view after an insert: the same zoom if the diagram fits on screen (with the margin),
 * else the zoom that fits it, never below MIN_ZOOM or above 100%; centered on the diagram.
 */
export function insertViewport(bounds: Bounds, viewport: Viewport, size: Size): Viewport {
  const width = Math.max(bounds.maxX - bounds.minX, 1e-9);
  const height = Math.max(bounds.maxY - bounds.minY, 1e-9);
  const roomX = Math.max(size.width - 2 * INSERT_MARGIN_PX, 1);
  const roomY = Math.max(size.height - 2 * INSERT_MARGIN_PX, 1);
  const fits = width * viewport.scale <= roomX && height * viewport.scale <= roomY;
  const fitted = Math.min(roomX / width, roomY / height, MAX_FIT_ZOOM);
  const scale = fits ? viewport.scale : Math.max(MIN_ZOOM, fitted);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return { x: size.width / 2 - cx * scale, y: size.height / 2 - cy * scale, scale };
}
