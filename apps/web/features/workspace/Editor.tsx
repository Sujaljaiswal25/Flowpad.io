"use client";

import { MAX_IMAGES_PER_CANVAS, MAX_IMAGES_PER_GUEST_CANVAS } from "@repo/common";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useStore } from "zustand";
import {
  createEditorStore,
  EditorStoreProvider,
  useEditorStore,
  useEditorStoreApi,
  LocalAdapter,
  createSyncSink,
  Canvas,
  ConflictNotice,
  ReadOnlyHint,
  StylePanel,
  Toolbar,
  useContainerSize,
  ZoomControls,
} from "@/features/editor";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { IS_DEV } from "@/shared/env-mode";
import { DevTools } from "@/features/devtools";
import { MainMenu } from "@/features/export";
import styles from "./Editor.module.css";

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
    // A guest scene lives in localStorage (about 5 MB), so guests get fewer images.
    const maxImages = adapterProp ? MAX_IMAGES_PER_CANVAS : MAX_IMAGES_PER_GUEST_CANVAS;
    return { adapter, store: createEditorStore(adapter, { waitForLoad: true, maxImages }) };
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
