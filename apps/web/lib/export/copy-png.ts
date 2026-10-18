import type { ExportScene, PngOptions, PngResult } from "./png";
import type { ExportScale } from "./limits";

// Copy as PNG (PRD EXP-5, LLD 9) with the Async Clipboard API: navigator.clipboard.write()
// with a ClipboardItem holding "image/png". Secure contexts only; Firefox and Safari need
// transient user activation, Chromium needs it or the clipboard-write permission. Safari
// (WebKit) treats the gesture as spent after an await, so write() is called synchronously
// in the click with a PROMISE of the blob, and the PNG is rendered meanwhile. A browser that
// rejects promise values (TypeError) gets one retry with the finished blob.

/** Copies are capped at 2x: pasted images are usually viewed at screen size. */
export const COPY_MAX_SCALE = 2;

export interface ClipboardEnv {
  isSecureContext: boolean;
  clipboard?: { write(items: ClipboardItem[]): Promise<void> };
  ClipboardItem?: {
    new (items: Record<string, Blob | Promise<Blob>>): ClipboardItem;
    supports?(type: string): boolean;
  };
}

/** What copyPng needs from the editor store. */
export interface CopyStore {
  getState(): ExportScene & { endTextEdit(): void };
}

export type CopyResult = { ok: true; scale: ExportScale; lowered: boolean } | { error: string };

/** The PNG renderer: exportPng (passed in, so this module stays free of React and Konva). */
export type RenderPng = (scene: ExportScene, options: PngOptions) => Promise<PngResult>;

export function copyScale(scale: ExportScale): { scale: ExportScale; capped: boolean } {
  return scale > COPY_MAX_SCALE
    ? { scale: COPY_MAX_SCALE, capped: true }
    : { scale, capped: false };
}

/** The confirmation after a copy at `used`, when `requested` was asked for. */
export function copiedMessage(requested: ExportScale, used: ExportScale): string {
  if (used === requested) return "Copied to clipboard";
  if (used === COPY_MAX_SCALE && requested > COPY_MAX_SCALE) {
    return `Copied at ${used}× (copies are at most ${COPY_MAX_SCALE}×)`;
  }
  return `Copied at ${used}× (a larger copy would be too big)`;
}

export function clipboardSupport(env: ClipboardEnv): "ok" | "insecure" | "unsupported" {
  if (!env.isSecureContext) return "insecure";
  if (!env.clipboard?.write || !env.ClipboardItem) return "unsupported";
  const supports = env.ClipboardItem.supports;
  if (typeof supports === "function" && !supports.call(env.ClipboardItem, "image/png")) {
    return "unsupported";
  }
  return "ok";
}

const DOWNLOAD_HINT = "Use Export PNG to download the image instead.";

/** A friendly message for a failed copy; never the raw exception. */
export function copyErrorMessage(error: unknown): string {
  if (error === "insecure") {
    return `Copying images needs a secure (https) page. ${DOWNLOAD_HINT}`;
  }
  if (error === "unsupported") {
    return `This browser cannot copy images to the clipboard. ${DOWNLOAD_HINT}`;
  }
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return `The browser blocked clipboard access. Allow it for this site, or ${DOWNLOAD_HINT.charAt(0).toLowerCase()}${DOWNLOAD_HINT.slice(1)}`;
  }
  return `The image could not be copied. ${DOWNLOAD_HINT}`;
}

/** Rejects the clipboard's blob promise with the export's own (user-facing) message. */
class ExportFailed extends Error {}

function browserEnv(): ClipboardEnv {
  return {
    isSecureContext: window.isSecureContext,
    clipboard: navigator.clipboard,
    ClipboardItem: typeof ClipboardItem === "undefined" ? undefined : ClipboardItem,
  };
}

/**
 * Copies the scene (or the selection) as PNG. Order matters for Safari's user gesture, and
 * nothing is awaited before write(): (1) an open text edit is saved, (2) the export starts,
 * (3) write() is called with a promise of the blob. Never throws.
 */
export async function copyPng(
  store: CopyStore,
  options: PngOptions,
  render: RenderPng,
  env: ClipboardEnv = browserEnv(),
): Promise<CopyResult> {
  const support = clipboardSupport(env);
  if (support !== "ok") return { error: copyErrorMessage(support) };
  const clipboard = env.clipboard as NonNullable<ClipboardEnv["clipboard"]>;
  const Item = env.ClipboardItem as NonNullable<ClipboardEnv["ClipboardItem"]>;

  store.getState().endTextEdit();
  const { scale } = copyScale(options.scale);
  let used: ExportScale = scale;
  const blob = render(store.getState(), { ...options, scale }).then((result) => {
    if ("error" in result) throw new ExportFailed(result.error);
    used = result.scale;
    return result.blob;
  });
  blob.catch(() => {}); // handled below; never an unhandled rejection

  const write = (value: Blob | Promise<Blob>) => {
    try {
      return clipboard.write([new Item({ "image/png": value })]);
    } catch (error) {
      return Promise.reject(error);
    }
  };

  try {
    try {
      await write(blob);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      await write(await blob); // promise values not accepted: once more with the blob
    }
  } catch (error) {
    // The export's own failure (too large, could not be created) explains it best.
    const exported = await blob.then(
      () => null,
      (reason: unknown) => reason,
    );
    if (exported instanceof ExportFailed) return { error: exported.message };
    return { error: copyErrorMessage(error) };
  }
  return { ok: true, scale: used, lowered: used < options.scale };
}
