"use client";

import { useEffect, useState } from "react";
import { createEditorStore } from "../../lib/store/editor-store";
import { EditorStoreProvider } from "../../lib/store/editor-store-context";
import { LocalAdapter } from "../../lib/sync/local-adapter";
import styles from "./Editor.module.css";

// Client-only (loaded with ssr: false). Guest mode for now: the scene comes from and is
// autosaved to localStorage. Konva rendering comes in task 1.2.
export function Editor() {
  const [{ adapter, store }] = useState(() => {
    const adapter = new LocalAdapter();
    return { adapter, store: createEditorStore(adapter) };
  });

  useEffect(() => {
    let cancelled = false;
    void adapter.load().then((elements) => {
      if (!cancelled) store.getState().hydrate(elements);
    });
    return () => {
      cancelled = true;
      adapter.dispose();
    };
  }, [adapter, store]);

  return (
    <EditorStoreProvider store={store}>
      <main className={styles.canvas} aria-label="Drawing canvas" />
    </EditorStoreProvider>
  );
}
