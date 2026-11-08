import { elementsToSvg } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { fontMetrics, measureText, wrapText } from "@/features/editor";
import { EXPORT_BACKGROUND } from "@/shared/theme";
import { elementsToExport } from "./export-elements";
import type { ExportScene } from "./png";

// SVG export (PRD EXP-4, LLD 9): the pure serializer in common with the real (Konva) text
// measurement, wrapping and font metrics, so text wraps and sits exactly as on the canvas.
// Always light theme colors (rule U3): element colors are written as stored, never mapped,
// and both backgrounds are EXPORT_BACKGROUND. svg.test.ts checks dark mode changes nothing.

export interface SvgExportOptions {
  /** width/height multiplier (the dialog always uses 1; the parity script uses others). */
  scale: number;
  background: boolean;
  /** Scene units around the content. */
  padding: number;
  selectionOnly: boolean;
}

export type SvgResult = { blob: Blob } | { error: string };

/**
 * The SVG text for elements already chosen for export (light theme colors). The dialog's
 * preview uses this too, so the preview is exactly the exported file at scale 1.
 */
export function sceneSvg(
  elements: readonly CanvasElement[],
  options: Pick<SvgExportOptions, "scale" | "background" | "padding">,
): string {
  return elementsToSvg(
    elements,
    {
      padding: options.padding,
      scale: options.scale,
      background: options.background ? EXPORT_BACKGROUND : null,
      labelBackground: EXPORT_BACKGROUND,
    },
    { measureText, wrapText, fontMetrics },
  );
}

/** The scene (or the selection) as an SVG file. Never throws; errors are user-facing. */
export async function exportSvg(scene: ExportScene, options: SvgExportOptions): Promise<SvgResult> {
  const elements = elementsToExport(scene.elements, scene.selectedIds, options.selectionOnly);
  if (elements.length === 0) return { error: "Nothing to export." };
  // Text is measured and wrapped with the real font, not a fallback that is still loading.
  await document.fonts.ready;
  try {
    return { blob: new Blob([sceneSvg(elements, options)], { type: "image/svg+xml" }) };
  } catch {
    return { error: "The SVG could not be created." };
  }
}
