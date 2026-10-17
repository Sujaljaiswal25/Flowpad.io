"use client";

import { useEffect, useRef, useState } from "react";
import { createEditorStore } from "../../lib/store/editor-store";
import { IS_DEV } from "../../lib/env-mode";
import { EditorStoreProvider } from "../../lib/store/editor-store-context";
import { LocalAdapter } from "../../lib/sync/local-adapter";
import { Canvas } from "./Canvas";
import { DevTools } from "./DevTools";
import { MainMenu } from "./MainMenu";
import { StylePanel } from "./StylePanel";
import { Toolbar } from "./Toolbar";
import styles from "./Editor.module.css";
import { useContainerSize } from "./use-container-size";
import { ZoomControls } from "./ZoomControls";

// Client-only (loaded with ssr: false). Guest mode for now: the scene comes from and is
// autosaved to localStorage.
export function Editor() {
  const [{ adapter, store }] = useState(() => {
    const adapter = new LocalAdapter();
    return { adapter, store: createEditorStore(adapter) };
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const size = useContainerSize(containerRef);

  useEffect(() => {
    let cancelled = false;
    void adapter.load().then((elements) => {
      if (!cancelled) store.getState().hydrate(elements);
    });
    return () => {
      cancelled = true;
      // An open text edit is saved before the adapter's final flush.
      store.getState().endTextEdit();
      adapter.dispose();
    };
  }, [adapter, store]);

  return (
    <EditorStoreProvider store={store}>
      <div className={styles.root}>
        <Canvas containerRef={containerRef} size={size} />
        <MainMenu size={size} />
        <Toolbar />
        <StylePanel />
        <ZoomControls size={size} />
        {IS_DEV && <DevTools />}
      </div>
    </EditorStoreProvider>
  );
}
