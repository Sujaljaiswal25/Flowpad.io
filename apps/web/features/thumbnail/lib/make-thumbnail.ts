import { THUMBNAIL_MAX_LENGTH, type CanvasElement } from "@repo/common";
import { exportPng, type ThumbnailOptions } from "@/features/export";

// The dashboard thumbnail of a scene: at most 320 px on the longer side, light theme, white
// background, small padding. PNG first; JPEG when the PNG data URL is over 100 KB.
// Light is forced, not chosen: exportPng renders through ExportStage, which always draws
// "light" with EXPORT_BACKGROUND and has no theme option (rule U3).

export const THUMBNAIL_MAX_SIDE = 320;
const THUMBNAIL_PADDING = 8;
const ATTEMPTS: Omit<ThumbnailOptions, "maxSide">[] = [
  { mimeType: "image/png" },
  { mimeType: "image/jpeg", quality: 0.75 },
  { mimeType: "image/jpeg", quality: 0.5 },
];

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}

/** A data URL within THUMBNAIL_MAX_LENGTH, or null (render failed or always too large). */
export async function makeThumbnailDataUrl(
  elements: ReadonlyMap<string, CanvasElement>,
): Promise<string | null> {
  const scene = { elements, selectedIds: new Set<string>() };
  for (const attempt of ATTEMPTS) {
    const result = await exportPng(scene, {
      scale: 1,
      background: true,
      padding: THUMBNAIL_PADDING,
      selectionOnly: false,
      thumbnail: { maxSide: THUMBNAIL_MAX_SIDE, ...attempt },
    });
    if ("error" in result) return null;
    const dataUrl = await blobToDataUrl(result.blob);
    if (dataUrl.length <= THUMBNAIL_MAX_LENGTH) return dataUrl;
  }
  return null;
}
