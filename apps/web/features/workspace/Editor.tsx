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
  HelpButton,
  ReadOnlyHint,
  ShortcutsDialog,
  StylePanel,
  Toolbar,
  useContainerSize,
  useHelpShortcut,
  useShortcutsHelp,
  ZoomControls,
} from "@/features/editor";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { IS_DEV } from "@/shared/env-mode";
import { DevTools } from "@/features/devtools";
import { MainMenu, type MainMenuAccount } from "@/features/export";
import { CanvasContextMenu } from "./CanvasContextMenu";
import { GuestHeader } from "./GuestHeader";
import styles from "./Editor.module.css";

export interface EditorProps {
  /** Where changes go. Defaults to a LocalAdapter (guest canvas in localStorage). */
  adapter?: SyncAdapter;
  /** Extra overlay UI (the signed-in canvas header; on /draw, shown inside the guest header). */
  header?: ReactNode;
  /** Signed-in account entries for the main menu (U6.4); omitted on /draw (Sign in, Sign up). */
  account?: MainMenuAccount;
}

// Client-only (loaded with ssr: false). Nothing editable is mounted until the adapter's
// first scene is in the store (waitForLoad), so an empty scene can never be drawn on and
// sent over the real one.
export function Editor({ adapter: adapterProp, header, account = null }: EditorProps) {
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
          <EditorBody account={account} />
        ) : (
          <p className={styles.loading} role="status">
            Loading canvas…
          </p>
        )}
        {/* A guest canvas (no adapter given) gets the guest header around the extra UI. */}
        {adapterProp ? header : <GuestHeader adapter={adapter}>{header}</GuestHeader>}
      </div>
    </EditorStoreProvider>
  );
}

/** The editable UI, mounted once the scene is loaded (the container is measured from then). */
function EditorBody({ account }: { account: MainMenuAccount }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const size = useContainerSize(containerRef);
  const canEdit = useEditorStore((state) => state.canEdit);
  const store = useEditorStoreApi();
  // One shortcuts dialog for the ? key, the main menu item and the bottom-right button.
  const help = useShortcutsHelp();
  useHelpShortcut(help.show);
  // The store knows the canvas size for actions started outside it (the AI insert).
  const { width, height } = size;
  useEffect(() => {
    store.getState().setViewSize({ width, height });
    return () => store.getState().setViewSize(null);
  }, [store, width, height]);
  return (
    <>
      <Canvas containerRef={containerRef} size={size} />
      <MainMenu size={size} account={account} onShowShortcuts={help.show} />
      <Toolbar />
      {canEdit ? <StylePanel /> : <ReadOnlyHint />}
      <ConflictNotice />
      <ZoomControls size={size} />
      <CanvasContextMenu containerRef={containerRef} />
      <HelpButton onOpen={help.show} />
      {help.open && <ShortcutsDialog onClose={help.close} />}
      {IS_DEV && canEdit && <DevTools />}
    </>
  );
}
