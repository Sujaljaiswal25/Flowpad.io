"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useStore } from "zustand";
import { createEditorStore } from "../../lib/store/editor-store";
import { IS_DEV } from "../../lib/env-mode";
import {
  EditorStoreProvider,
  useEditorStore,
  useEditorStoreApi,
} from "../../lib/store/editor-store-context";
import { LocalAdapter } from "../../lib/sync/local-adapter";
import type { SyncAdapter } from "../../lib/sync/sync-adapter";
import { createSyncSink } from "../../lib/sync/sync-sink";
import { Canvas } from "./Canvas";
import { DevTools } from "./DevTools";
import { MainMenu } from "./MainMenu";
import { ConflictNotice } from "./ConflictNotice";
import { ReadOnlyHint } from "./ReadOnlyHint";
import { StylePanel } from "./StylePanel";
import { Toolbar } from "./Toolbar";
import styles from "./Editor.module.css";
import { useContainerSize } from "./use-container-size";
import { ZoomControls } from "./ZoomControls";

export interface EditorProps {
  /** Where changes go. Defaults to a LocalAdapter (guest canvas in localStorage). */
  adapter?: SyncAdapter;
  /** Extra overlay UI (the signed-in canvas header). */
  header?: ReactNode;
}

// Client-only (loaded with ssr: false). Nothing editable is mounted until the adapter's
// first scene is in the store (waitForLoad), so an empty scene can never be drawn on and
// sent over the real one.
export function Editor({ adapter: adapterProp, header }: EditorProps) {
  const [{ adapter, store }] = useState(() => {
    const adapter: SyncAdapter = adapterProp ?? new LocalAdapter();
    return { adapter, store: createEditorStore(adapter, { waitForLoad: true }) };
  });
  const loaded = useStore(store, (state) => state.loaded);

  useEffect(() => {
    let cancelled = false;
    // Here, not in the useState initializer: StrictMode runs initializers twice and keeps
    // one result, so attaching there could hand the adapter a store React threw away.
    adapter.attach?.(createSyncSink(store));
    void adapter.load().then((elements) => {
      if (!cancelled && !store.getState().loaded) store.getState().hydrate(elements);
    });
    return () => {
      cancelled = true;
      // An open text edit is saved before the adapter's final flush.
      store.getState().endTextEdit();
      store.getState().dispose();
      adapter.dispose();
    };
  }, [adapter, store]);

  return (
    <EditorStoreProvider store={store}>
      <div className={styles.root}>
        {loaded ? (
          <EditorBody />
        ) : (
          <p className={styles.loading} role="status">
            Loading canvas…
          </p>
        )}
        {header}
      </div>
    </EditorStoreProvider>
  );
}

/** The editable UI, mounted once the scene is loaded (the container is measured from then). */
function EditorBody() {
  const containerRef = useRef<HTMLDivElement>(null);
  const size = useContainerSize(containerRef);
  const canEdit = useEditorStore((state) => state.canEdit);
  const store = useEditorStoreApi();
  // The store knows the canvas size for actions started outside it (the AI insert).
  const { width, height } = size;
  useEffect(() => {
    store.getState().setViewSize({ width, height });
    return () => store.getState().setViewSize(null);
  }, [store, width, height]);
  return (
    <>
      <Canvas containerRef={containerRef} size={size} />
      <MainMenu size={size} />
      <Toolbar />
      {canEdit ? <StylePanel /> : <ReadOnlyHint />}
      <ConflictNotice />
      <ZoomControls size={size} />
      {IS_DEV && canEdit && <DevTools />}
    </>
  );
}
