"use client";

import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { useStore } from "zustand";
import type { EditorStore, EditorStoreApi } from "./editor-store";

const EditorStoreContext = createContext<EditorStoreApi | null>(null);

export function EditorStoreProvider({
  store,
  children,
}: {
  store: EditorStoreApi;
  children: ReactNode;
}) {
  return <EditorStoreContext.Provider value={store}>{children}</EditorStoreContext.Provider>;
}

/** The store itself, for event handlers that need the latest state without re-rendering. */
export function useEditorStoreApi(): EditorStoreApi {
  const store = useContext(EditorStoreContext);
  if (!store) throw new Error("Editor store hooks must be used inside <EditorStoreProvider>");
  return store;
}

/** Reads from the editor store. Select the smallest slice you need. */
export function useEditorStore<T>(selector: (state: EditorStore) => T): T {
  return useStore(useEditorStoreApi(), selector);
}
