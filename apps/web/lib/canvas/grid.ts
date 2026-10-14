import type { Viewport } from "@repo/common";

// The dot grid is a CSS background on the canvas container (LLD 8.2), not Konva nodes.

/** Grid spacing in scene units. */
export const GRID_SIZE = 20;
/** Closer dots turn into a gray blur, so the spacing doubles below this (screen px). */
const MIN_DOT_SPACING_PX = 8;

/** Dot spacing on screen for a zoom level. */
export function gridSpacing(scale: number): number {
  let spacing = GRID_SIZE * scale;
  while (spacing < MIN_DOT_SPACING_PX) spacing *= 2;
  return spacing;
}

/** Background size and position so the dots move and scale with the viewport. */
export function gridBackground(viewport: Viewport): {
  backgroundSize: string;
  backgroundPosition: string;
} {
  const spacing = gridSpacing(viewport.scale);
  return {
    backgroundSize: `${spacing}px ${spacing}px`,
    backgroundPosition: `${viewport.x}px ${viewport.y}px`,
  };
}
