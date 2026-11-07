// Viewport math, LLD section 8.3. Element data and WS messages use scene coordinates;
// convert from screen (container-relative) coordinates only at the edge.

export interface Point {
  x: number;
  y: number;
}

/** Stage position (screen pixels) and scale. */
export interface Viewport {
  x: number;
  y: number;
  scale: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 10;

const ZOOM_STEP = 0.1;
// Absorbs floating point noise such as 1.1 * 10 = 11.000000000000002.
const STEP_EPSILON = 1e-6;

export function clampZoom(scale: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}

export function screenToScene(point: Point, viewport: Viewport): Point {
  return {
    x: (point.x - viewport.x) / viewport.scale,
    y: (point.y - viewport.y) / viewport.scale,
  };
}

export function sceneToScreen(point: Point, viewport: Viewport): Point {
  return {
    x: point.x * viewport.scale + viewport.x,
    y: point.y * viewport.scale + viewport.y,
  };
}

/** Zooms to `newScale` (clamped) while the scene point under `pointer` stays in place. */
export function zoomAtPoint(viewport: Viewport, pointer: Point, newScale: number): Viewport {
  if (!Number.isFinite(newScale)) return viewport;
  const scale = clampZoom(newScale);
  const scenePoint = screenToScene(pointer, viewport);
  return {
    x: pointer.x - scenePoint.x * scale,
    y: pointer.y - scenePoint.y * scale,
    scale,
  };
}

/** The next 10% zoom step in `direction` (used by the zoom buttons), clamped. */
export function stepZoom(scale: number, direction: 1 | -1): number {
  const steps = scale / ZOOM_STEP;
  const next =
    direction > 0 ? Math.floor(steps + STEP_EPSILON) + 1 : Math.ceil(steps - STEP_EPSILON) - 1;
  return clampZoom(next * ZOOM_STEP);
}
