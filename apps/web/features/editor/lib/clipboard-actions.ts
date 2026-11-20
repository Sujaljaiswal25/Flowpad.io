import { COPY_TOO_LARGE, ClipboardMemory, PASTE_OFFSET_PX, parseClipboard } from "./clipboard";
import { clipboardTooLarge, serializeClipboard } from "./clipboard";
import { insertImageFiles } from "./images/insert-image-files";
import type { EditorStoreApi } from "../store/editor-store";

// What copy, cut and paste DO, shared by the native clipboard events (Ctrl/Cmd+C, X, V: see
// native-clipboard.ts) and by the canvas context menu (clipboard-commands.ts). Nothing about
// WHERE the data comes from or goes to lives here: the overlay-focus guard and the rule "the
// in-memory copy only when the event has no clipboardData" stay in the native handlers.
// Every limit (5 MB, per-element validation, 1,000 elements, foreign text, image checks) is
// applied here, so both paths have the same ones.

const memories = new WeakMap<EditorStoreApi, ClipboardMemory>();

/** The one in-memory copy (and paste offset counter) of an editor store. */
export function clipboardMemoryFor(store: EditorStoreApi): ClipboardMemory {
  let memory = memories.get(store);
  if (!memory) {
    memory = new ClipboardMemory();
    memories.set(store, memory);
  }
  return memory;
}

/**
 * The clipboard text for the selection (whole groups), remembered in memory; null when there
 * is nothing to copy or it is over 5 MB (a notice says so, and nothing is remembered).
 */
export function copyText(store: EditorStoreApi, memory: ClipboardMemory): string | null {
  const elements = store.getState().copySelection();
  if (elements.length === 0) return null;
  const text = serializeClipboard(elements);
  if (clipboardTooLarge(text)) {
    store.getState().showNotice(COPY_TOO_LARGE);
    return null;
  }
  memory.remember(text);
  return text;
}

/**
 * Copy, then delete the selection (one undo step). Null, and nothing deleted, for a viewer,
 * during a move, or when the copy was not possible (too large).
 */
export function cutText(store: EditorStoreApi, memory: ClipboardMemory): string | null {
  const state = store.getState();
  if (!state.canEdit || state.move) return null;
  const text = copyText(store, memory);
  if (text !== null) store.getState().deleteSelected();
  return text;
}

/** What a paste found on the clipboard. */
export interface PasteContent {
  /** text/plain, null or empty when there is none. */
  text: string | null | undefined;
  /** Image files (or blobs) on the clipboard. */
  files: readonly Blob[];
}

export type PasteOutcome =
  /** Our elements: pasted (accepted) or refused (viewer, busy, scene full). */
  | { kind: "scene"; accepted: boolean }
  /** Image files: the insert is running; `done` resolves after its message was shown. */
  | { kind: "images"; done: Promise<void> }
  /** Foreign text, no usable file or nothing at all. */
  | { kind: "nothing" };

/**
 * Pastes our clipboard JSON (each paste of the same content lands one step further away), or
 * else image files (insertImageFiles, one commit). Foreign text, text over 5 MB, unknown
 * versions and invalid elements are ignored (parseClipboard, at most 1,000 elements).
 */
export function pasteContent(
  store: EditorStoreApi,
  memory: ClipboardMemory,
  { text, files }: PasteContent,
): PasteOutcome {
  const elements = text ? parseClipboard(text) : null;
  if (text && elements) {
    const scale = store.getState().viewport.scale;
    const step = (PASTE_OFFSET_PX * memory.nextPasteStep(text)) / scale;
    return {
      kind: "scene",
      accepted: store.getState().pasteIntoScene(elements, { x: step, y: step }),
    };
  }
  if (files.length === 0) return { kind: "nothing" };
  const done = insertImageFiles(store, files, null).then((message) => {
    if (message) store.getState().showNotice(message);
  });
  return { kind: "images", done };
}
