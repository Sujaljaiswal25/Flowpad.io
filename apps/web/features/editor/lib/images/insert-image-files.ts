import type { Point } from "@repo/common";
import type { EditorStoreApi } from "../../store/editor-store";
import { INSERT_REFUSED, imageLimitMessage, insertImagesMessage } from "./insert-images";
import { IMAGE_ERRORS, loadImageFile } from "./load-image";
import type { LoadImageResult, LoadedImage } from "./load-image";

/**
 * Inserts image files (menu picker, drop, paste) as ONE commit with ONE undo step. Checks
 * the store first so refused files are never decoded, loads only as many files as there are
 * image slots (one at a time, to keep memory low), then `insertImages` checks everything
 * again because the canvas may have changed while the files were read. `center` is a scene
 * point, or null for the view center at insert time. Returns a message for the user, or
 * null; a viewer gets the "View only" hint instead.
 */
export async function insertImageFiles(
  store: EditorStoreApi,
  files: readonly Blob[],
  center: Point | null,
  load: (file: Blob) => Promise<LoadImageResult> = loadImageFile,
): Promise<string | null> {
  if (files.length === 0) return null;
  const check = store.getState().canInsertImages();
  if (check.status === "readOnly") {
    store.getState().noteReadOnly();
    return null;
  }
  const cap = store.getState().imageCap;
  if (check.status === "limit") return imageLimitMessage(cap, files.length, 0);
  if (check.status !== "ok") return INSERT_REFUSED[check.status];

  const toLoad = files.slice(0, check.slots);
  const loaded: LoadedImage[] = [];
  const errors: string[] = [];
  for (const file of toLoad) {
    const result = await load(file);
    if (result.ok) loaded.push(result.image);
    else errors.push(result.error);
  }
  let overCap = files.length - toLoad.length;
  let inserted = 0;
  if (loaded.length > 0) {
    const result = store.getState().insertImages(loaded, center);
    // Never expected (loadImageFile checks the src), but counted rather than lost.
    for (let i = 0; i < result.invalid; i++) errors.push(IMAGE_ERRORS.unreadable);
    switch (result.status) {
      case "inserted":
        inserted = result.count;
        overCap += result.skipped;
        break;
      case "readOnly":
        store.getState().noteReadOnly();
        return null;
      case "limit":
        overCap += result.skipped;
        break;
      case "invalid":
        break;
      default:
        return INSERT_REFUSED[result.status];
    }
  }
  return insertImagesMessage({ files: files.length, inserted, overCap, errors, cap });
}
