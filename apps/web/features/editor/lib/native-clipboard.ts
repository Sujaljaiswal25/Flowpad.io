import type { ClipboardMemory } from "./clipboard";
import { copyText, cutText, pasteContent } from "./clipboard-actions";
import { filesFrom } from "./images/insert-images";
import type { EditorStoreApi } from "../store/editor-store";

// Ctrl/Cmd+C, X and V through the browser's native clipboard events (no permission prompts).
// The system clipboard is preferred; the in-memory copy is used for a paste only when the
// event has NO clipboardData. An event is ignored whenever `ignore` says so (a modal, a text
// field or an overlay control has focus). preventDefault only when acting. What copy, cut and
// paste do lives in clipboard-actions.ts (shared with the context menu).

/** The part of ClipboardEvent the handlers use (a fake in tests). */
export interface NativeClipboardEvent {
  clipboardData: Pick<DataTransfer, "setData" | "getData" | "files" | "items"> | null;
  target: EventTarget | null;
  preventDefault(): void;
}

export interface NativeClipboardHandlers {
  onCopy(event: NativeClipboardEvent): void;
  onCut(event: NativeClipboardEvent): void;
  onPaste(event: NativeClipboardEvent): void;
}

export function createNativeClipboardHandlers(options: {
  store: EditorStoreApi;
  memory: ClipboardMemory;
  /** True when the event belongs to something else (modal, text field, overlay control). */
  ignore(event: NativeClipboardEvent): boolean;
}): NativeClipboardHandlers {
  const { store, memory, ignore } = options;

  /** Puts the text on the event and stops the browser's own copy. */
  const give = (event: NativeClipboardEvent, text: string | null): boolean => {
    if (text === null) return false;
    event.clipboardData?.setData("text/plain", text);
    event.preventDefault();
    return true;
  };

  /**
   * A viewer cannot cut or paste (the Edit menu; the keys are stopped in useShortcuts).
   * preventDefault without setData leaves the clipboard untouched.
   */
  const refuseViewer = (event: NativeClipboardEvent): boolean => {
    if (store.getState().canEdit) return false;
    event.preventDefault();
    store.getState().noteReadOnly();
    return true;
  };

  return {
    onCopy(event) {
      if (ignore(event)) return;
      give(event, copyText(store, memory));
    },

    onCut(event) {
      if (ignore(event) || refuseViewer(event) || store.getState().move) return;
      give(event, cutText(store, memory));
    },

    onPaste(event) {
      if (ignore(event) || refuseViewer(event)) return;
      // The memory stands in only when the event carries no clipboardData at all.
      const text = event.clipboardData ? event.clipboardData.getData("text/plain") : memory.text;
      const outcome = pasteContent(store, memory, {
        text,
        files: filesFrom(event.clipboardData),
      });
      if (outcome.kind === "scene") {
        if (outcome.accepted) event.preventDefault();
      } else if (outcome.kind === "images") {
        event.preventDefault();
      }
    },
  };
}
