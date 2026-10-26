import { renderBounds } from "@repo/common";
import type { Bounds, CanvasElement, MeasureText, Viewport } from "@repo/common";

// Viewport culling (LLD 8.8): the scene layer renders only elements whose drawn area meets
// the visible scene box plus a margin. On-screen only: exports render every element.
// renderBounds (what an element draws) lives in common, shared with export.

/**
 * Extra margin on each side, as a fraction of the screen size. Culling is recomputed every
 * animation frame while panning or zooming, so a small margin is enough to avoid pop-in.
 */
export const CULL_MARGIN = 0.1;

/** The visible scene box, grown by `marginRatio` of the screen on every side. */
export function viewBounds(
  viewport: Viewport,
  size: { width: number; height: number },
  marginRatio = CULL_MARGIN,
): Bounds {
  const w = size.width / viewport.scale;
  const h = size.height / viewport.scale;
  const minX = 0 - viewport.x / viewport.scale; // 0 - x avoids -0
  const minY = 0 - viewport.y / viewport.scale;
  return {
    minX: minX - w * marginRatio,
    minY: minY - h * marginRatio,
    maxX: minX + w + w * marginRatio,
    maxY: minY + h + h * marginRatio,
  };
}

const intersects = (a: Bounds, b: Bounds) =>
  a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/**
 * A culling function that keeps its last result: ids of `ordered` (bottom to top) that meet
 * `view`, plus every id in `always` (selected, moving or edited elements need their nodes).
 * Returns the previous array when the ids did not change, so React can skip the render.
 */
export function createCuller(measure: MeasureText) {
  let last: string[] = [];
  return (
    ordered: readonly CanvasElement[],
    view: Bounds,
    always: ReadonlySet<string>,
  ): string[] => {
    const ids: string[] = [];
    for (const element of ordered) {
      if (always.has(element.id) || intersects(renderBounds(element, measure), view)) {
        ids.push(element.id);
      }
    }
    if (sameIds(ids, last)) return last;
    last = ids;
    return ids;
  };
}
