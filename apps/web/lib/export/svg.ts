import { elementsToSvg } from "@repo/common";
import { fontMetrics, measureText, wrapText } from "../canvas/text-measure";
import { CANVAS_BACKGROUND } from "../theme";
import { elementsToExport } from "./export-elements";
import type { ExportScene } from "./png";

// SVG export (PRD EXP-4, LLD 9): the pure serializer in common with the real (Konva) text
// measurement, wrapping and font metrics, so text wraps and sits exactly as on the canvas.
// Light theme colors.

export interface SvgExportOptions {
  /** width/height multiplier (the dialog always uses 1; the parity script uses others). */
  scale: number;
  background: boolean;
  /** Scene units around the content. */
  padding: number;
  selectionOnly: boolean;
}

export type SvgResult = { blob: Blob } | { error: string };

/** The scene (or the selection) as an SVG file. Never throws; errors are user-facing. */
export async function exportSvg(scene: ExportScene, options: SvgExportOptions): Promise<SvgResult> {
  const elements = elementsToExport(scene.elements, scene.selectedIds, options.selectionOnly);
  if (elements.length === 0) return { error: "Nothing to export." };
  // Text is measured and wrapped with the real font, not a fallback that is still loading.
  await document.fonts.ready;
  try {
    const svg = elementsToSvg(
      elements,
      {
        padding: options.padding,
        scale: options.scale,
        background: options.background ? CANVAS_BACKGROUND : null,
        labelBackground: CANVAS_BACKGROUND,
      },
      { measureText, wrapText, fontMetrics },
    );
    return { blob: new Blob([svg], { type: "image/svg+xml" }) };
  } catch {
    return { error: "The SVG could not be created." };
  }
}
