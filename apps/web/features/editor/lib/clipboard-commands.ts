import { MAX_CLIPBOARD_BYTES } from "./clipboard";
import type { ClipboardMemory } from "./clipboard";
import { copyText, cutText, pasteContent } from "./clipboard-actions";
import type { PasteContent } from "./clipboard-actions";
import type { EditorStoreApi } from "../store/editor-store";

// Copy, cut and paste for the canvas context menu (task U6.7). The shortcuts use the native
// clipboard events (native-clipboard.ts); a menu click has no event, so it uses the async
// Clipboard API. What copy, cut and paste DO, and every limit, is shared (clipboard-actions.ts).
// The first paste can make the browser ask for permission; when the system clipboard cannot be
// read or written the in-app copy stands in.

export const NOTHING_TO_PASTE = "Nothing to paste";
export const COPIED_IN_APP_ONLY =
  "Copied for pasting in this app only: the browser did not allow the clipboard.";

/** The parts of navigator.clipboard used here (a fake in tests; every method may be missing). */
export interface ClipboardLike {
  read?(): Promise<readonly ClipboardItemLike[]>;
  readText?(): Promise<string>;
  writeText?(text: string): Promise<void>;
}
export interface ClipboardItemLike {
  readonly types: readonly string[];
  getType(type: string): Promise<Blob>;
}

/**
 * What is on the system clipboard: its text (null when none, or over 5 MB: such a blob is
 * never read) and image blobs. Tries read() (text and images), then readText(). Null when the
 * clipboard cannot be read at all (no API, permission denied).
 */
export async function readClipboardPayload(
  clipboard: ClipboardLike | undefined,
): Promise<{ text: string | null; files: Blob[] } | null> {
  if (!clipboard) return null;
  if (clipboard.read) {
    try {
      let text: string | null = null;
      const files: Blob[] = [];
      for (const item of await clipboard.read()) {
        if (text === null && item.types.includes("text/plain")) {
          const blob = await item.getType("text/plain");
          if (blob.size <= MAX_CLIPBOARD_BYTES) text = await blob.text();
        }
        const imageType = item.types.find((type) => type.startsWith("image/"));
        if (imageType) files.push(await item.getType(imageType));
      }
      return { text, files };
    } catch {
      // Refused or unsupported: readText may still work.
    }
  }
  if (clipboard.readText) {
    try {
      return { text: await clipboard.readText(), files: [] };
    } catch {
      // Denied: the caller falls back to the in-app copy.
    }
  }
  return null;
}

/**
 * Writes already-remembered text to the system clipboard. A refusal or a missing API keeps
 * the in-app copy and says so.
 */
async function writeSystem(
  store: EditorStoreApi,
  clipboard: ClipboardLike | undefined,
  text: string,
): Promise<void> {
  try {
    if (!clipboard?.writeText) throw new Error("no clipboard API");
    await clipboard.writeText(text);
  } catch {
    store.getState().showNotice(COPIED_IN_APP_ONLY);
  }
}

/** Copy the selection. writeText is called before any await (inside the click's gesture). */
export async function copyToClipboard(
  store: EditorStoreApi,
  memory: ClipboardMemory,
  clipboard: ClipboardLike | undefined,
): Promise<void> {
  const text = copyText(store, memory);
  if (text !== null) await writeSystem(store, clipboard, text);
}

/** Cut the selection: copy, then delete it (one undo step). Editors only. */
export async function cutToClipboard(
  store: EditorStoreApi,
  memory: ClipboardMemory,
  clipboard: ClipboardLike | undefined,
): Promise<void> {
  const text = cutText(store, memory);
  if (text !== null) await writeSystem(store, clipboard, text);
}

/**
 * Paste. The system clipboard wins; when it cannot be read the in-app copy is used. Anything
 * unusable (foreign text, nothing) shows "Nothing to paste".
 */
export async function pasteFromClipboard(
  store: EditorStoreApi,
  memory: ClipboardMemory,
  clipboard: ClipboardLike | undefined,
): Promise<void> {
  const payload = await readClipboardPayload(clipboard);
  const content: PasteContent = payload ?? { text: memory.text, files: [] };
  const outcome = pasteContent(store, memory, content);
  if (outcome.kind === "nothing") store.getState().showNotice(NOTHING_TO_PASTE);
  else if (outcome.kind === "images") await outcome.done;
}
