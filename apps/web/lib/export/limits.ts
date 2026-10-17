import { exportPixelSize } from "@repo/common";
import type { Bounds } from "@repo/common";

// Browser canvas size limits for image export (LLD 9). Chrome and Firefox allow larger
// canvases; these values are safe for desktop browsers. Mobile Safari's limit is lower
// (about 16.7 M pixels), so a large export can still fail there; exportPng then reports it.

/** Largest canvas width or height, in pixels. */
export const MAX_CANVAS_SIDE = 16_384;
/** Largest canvas area, in pixels. */
export const MAX_CANVAS_PIXELS = 50_000_000;

export type ExportScale = 1 | 2 | 3;

export type FitResult = { scale: ExportScale; width: number; height: number } | { error: string };

const fits = ({ width, height }: { width: number; height: number }) =>
  width <= MAX_CANVAS_SIDE && height <= MAX_CANVAS_SIDE && width * height <= MAX_CANVAS_PIXELS;

const formatPx = (n: number) => n.toLocaleString("en-US");

/**
 * The largest scale up to `requested` whose output (exportPixelSize) fits the canvas
 * limits, or an error when even 1x is too big.
 */
export function fitExportScale(bounds: Bounds, requested: ExportScale): FitResult {
  for (let scale = requested; scale >= 1; scale--) {
    const size = exportPixelSize(bounds, scale);
    if (fits(size)) return { scale: scale as ExportScale, ...size };
  }
  const { width, height } = exportPixelSize(bounds, 1);
  return {
    error: `The image would be too large (${formatPx(width)} × ${formatPx(height)} px). Export a selection, or move elements closer together.`,
  };
}
