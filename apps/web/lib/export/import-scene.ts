import {
  MAX_SCENE_FILE_BYTES,
  boxesIntersect,
  getElementBounds,
  getSelectionBounds,
  parseScene,
} from "@repo/common";
import type { CanvasElement, ParseSceneResult, Point, Viewport } from "@repo/common";
import { viewBounds } from "../canvas/culling";

// JSON import (LLD 9): read and parse once, then place the content.

type Size = { width: number; height: number };

/** Waits until the browser has painted (so a "Loading..." state shows before parsing). */
const afterPaint = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

/** Reads and parses a picked file. Never throws; errors are short and user-facing. */
export async function readSceneFile(file: File): Promise<ParseSceneResult> {
  // Checked before reading, so a huge file is never loaded into memory.
  if (file.size > MAX_SCENE_FILE_BYTES) {
    return { elements: [], dropped: 0, error: "The file is too large (max 10 MB)." };
  }
  let text: string;
  try {
    text = await file.text();
  } catch {
    return { elements: [], dropped: 0, error: "The file could not be read." };
  }
  await afterPaint();
  return parseScene(text);
}

const center = (b: { minX: number; minY: number; maxX: number; maxY: number }): Point => ({
  x: (b.minX + b.maxX) / 2,
  y: (b.minY + b.maxY) / 2,
});

/** Add mode: the offset that puts the content's center at the center of the view. */
export function addOffset(
  elements: readonly CanvasElement[],
  viewport: Viewport,
  size: Size,
): Point {
  const bounds = getSelectionBounds(elements);
  if (!bounds) return { x: 0, y: 0 };
  const from = center(bounds);
  const to = center(viewBounds(viewport, size, 0));
  return { x: to.x - from.x, y: to.y - from.y };
}

/**
 * Replace mode keeps the file's coordinates. When none of the content would be visible,
 * this returns a viewport (same zoom) centered on it; otherwise null (keep the view).
 */
export function replaceViewport(
  elements: readonly CanvasElement[],
  viewport: Viewport,
  size: Size,
): Viewport | null {
  const bounds = getSelectionBounds(elements);
  if (!bounds) return null;
  const view = viewBounds(viewport, size, 0);
  if (elements.some((el) => boxesIntersect(getElementBounds(el), view))) return null;
  const c = center(bounds);
  const { scale } = viewport;
  return { x: size.width / 2 - c.x * scale, y: size.height / 2 - c.y * scale, scale };
}
