import { exportPixelSize, getExportBounds } from "@repo/common";
import type { Bounds, CanvasElement } from "@repo/common";
import type Konva from "konva";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { ExportStage } from "../../components/editor/ExportStage";
import { measureText } from "../canvas/text-measure";
import { elementsToExport } from "./export-elements";
import { fitExportScale } from "./limits";
import type { ExportScale } from "./limits";

// PNG export (PRD EXP-1, LLD 9). Browser only: renders an off-screen Konva stage that is
// never attached to the page, then destroys it.

export interface PngOptions {
  scale: ExportScale;
  background: boolean;
  /** Scene units around the content. */
  padding: number;
  selectionOnly: boolean;
}

export type PngResult = { blob: Blob; scale: ExportScale } | { error: string };

/** What exportPng reads from the editor store. */
export interface ExportScene {
  elements: ReadonlyMap<string, CanvasElement>;
  selectedIds: ReadonlySet<string>;
}

const FAILED = "The image could not be created. Try a smaller scale or a selection.";
/** A render that never becomes ready is given up on (the stage is still destroyed). */
const RENDER_TIMEOUT_MS = 10_000;

/** Renders the scene (or the selection) to a PNG. Never throws; errors are user-facing. */
export async function exportPng(scene: ExportScene, options: PngOptions): Promise<PngResult> {
  const elements = elementsToExport(scene.elements, scene.selectedIds, options.selectionOnly);
  // Text is measured with the real font, not a fallback that is still loading.
  await document.fonts.ready;
  const bounds = getExportBounds(elements, options.padding, measureText);
  if (!bounds) return { error: "Nothing to export." };
  const fit = fitExportScale(bounds, options.scale);
  if ("error" in fit) return fit;
  try {
    const blob = await renderPng(elements, bounds, fit.scale, options.background);
    return blob && blob.size > 0 ? { blob, scale: fit.scale } : { error: FAILED };
  } catch {
    return { error: FAILED };
  }
}

/** Mounts ExportStage on a detached container, encodes it, and always unmounts it. */
async function renderPng(
  elements: readonly CanvasElement[],
  bounds: Bounds,
  scale: ExportScale,
  background: boolean,
): Promise<Blob | null> {
  const { width, height } = exportPixelSize(bounds, 1);
  const container = document.createElement("div");
  const root = createRoot(container);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const stage = await new Promise<Konva.Stage>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("export render timed out")), RENDER_TIMEOUT_MS);
      root.render(
        createElement(ExportStage, {
          elements,
          bounds,
          width,
          height,
          background,
          onReady: resolve,
        }),
      );
    });
    // pixelRatio multiplies the stage size: the output is exportPixelSize(bounds, scale),
    // whatever the screen's devicePixelRatio is.
    return await stage.toBlob({ pixelRatio: scale });
  } finally {
    clearTimeout(timer);
    // Unmounting destroys the Konva stage and its canvases, also after an error.
    root.unmount();
  }
}
