import { exportPixelSize, getExportBounds } from "@repo/common";
import type { Bounds, CanvasElement } from "@repo/common";
import type Konva from "konva";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { ExportStage } from "../components/ExportStage";
import { imageCache, measureText } from "@/features/editor";
import { elementsToExport } from "./export-elements";
import { fitExportScale, fitToMaxSide } from "./limits";
import type { ExportScale } from "./limits";

// PNG export (PRD EXP-1, LLD 9). Browser only: renders an off-screen Konva stage that is
// never attached to the page, then destroys it.

/** A small dashboard preview instead of a full-size export (task 3.7). */
export interface ThumbnailOptions {
  /** The longer side in pixels (never enlarged). */
  maxSide: number;
  mimeType: "image/png" | "image/jpeg";
  /** JPEG quality, 0 to 1. */
  quality?: number;
}

export interface PngOptions {
  scale: ExportScale;
  background: boolean;
  /** Scene units around the content. */
  padding: number;
  selectionOnly: boolean;
  /** Fit to `maxSide` instead of `scale`; the light theme background is always drawn. */
  thumbnail?: ThumbnailOptions;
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
  const chosen = elementsToExport(scene.elements, scene.selectedIds, options.selectionOnly);
  // Text is measured with the real font, not a fallback that is still loading, and every
  // image is decoded first, so ExportStage draws it in its first render. An image that
  // cannot be decoded is left out (it would only be the canvas placeholder).
  const srcs = chosen.flatMap((el) => (el.type === "image" && el.src ? [el.src] : []));
  await Promise.all([document.fonts.ready, imageCache.ensureDecoded(srcs)]);
  const elements = chosen.filter((el) => el.type !== "image" || imageCache.isReady(el.src));
  const bounds = getExportBounds(elements, options.padding, measureText);
  if (!bounds) return { error: "Nothing to export." };
  const { thumbnail } = options;
  let pixelRatio: number;
  if (thumbnail) {
    const { width, height } = exportPixelSize(bounds, 1);
    pixelRatio = fitToMaxSide(width, height, thumbnail.maxSide).scale;
  } else {
    const fit = fitExportScale(bounds, options.scale);
    if ("error" in fit) return fit;
    pixelRatio = fit.scale;
  }
  try {
    const blob = await renderPng(elements, bounds, {
      pixelRatio,
      background: thumbnail ? true : options.background,
      mimeType: thumbnail?.mimeType ?? "image/png",
      quality: thumbnail?.quality,
    });
    const scale = thumbnail ? options.scale : (pixelRatio as ExportScale);
    return blob && blob.size > 0 ? { blob, scale } : { error: FAILED };
  } catch {
    return { error: FAILED };
  }
}

/** Mounts ExportStage on a detached container, encodes it, and always unmounts it. */
type RenderOptions = {
  /** Output pixels per scene unit. */
  pixelRatio: number;
  background: boolean;
  mimeType: "image/png" | "image/jpeg";
  quality?: number;
};

async function renderPng(
  elements: readonly CanvasElement[],
  bounds: Bounds,
  { pixelRatio, background, mimeType, quality }: RenderOptions,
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
    return await stage.toBlob({ pixelRatio, mimeType, quality });
  } finally {
    clearTimeout(timer);
    // Unmounting destroys the Konva stage and its canvases, also after an error.
    root.unmount();
  }
}
