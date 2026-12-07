"use client";

import { IMAGE_MIME_TYPES } from "@repo/common";
import { useState } from "react";
import type { ChangeEvent } from "react";
import { insertImageFiles } from "../lib/images/insert-image-files";
import { useEditorStoreApi } from "../store/editor-store-context";

/**
 * The "Insert image" file picker, shared by the toolbar button and the main menu. Spread
 * `inputProps` on a hidden <input> and call `pick()` inside the click, so the browser opens
 * its dialog. `onMessage` gets what could not be inserted.
 */
export function useImagePicker(onMessage: (message: string) => void) {
  const store = useEditorStoreApi();
  // Held in state (a callback ref), so nothing built during render reads a ref.
  const [input, setInput] = useState<HTMLInputElement | null>(null);

  const pick = () => {
    if (!store.getState().canEdit) return;
    // Text being typed is saved first; an open edit would make the insert wait.
    store.getState().endTextEdit();
    input?.click();
  };

  const onChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    // Cleared so picking the same files again fires change again.
    event.target.value = "";
    const message = await insertImageFiles(store, files, null);
    if (message) onMessage(message);
  };

  return {
    pick,
    inputProps: {
      ref: setInput,
      type: "file",
      accept: IMAGE_MIME_TYPES.join(","),
      multiple: true,
      tabIndex: -1,
      "aria-hidden": true,
      onChange: (event: ChangeEvent<HTMLInputElement>) => void onChange(event),
    },
  } as const;
}
