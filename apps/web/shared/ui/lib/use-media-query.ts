"use client";

import { useMemo, useSyncExternalStore } from "react";
import { COMPACT_QUERY, createMediaQueryStore } from "./media-query";

/**
 * Whether a media query matches, live. useSyncExternalStore reads the real value on the
 * first client render (no flash, no layout effect); the server snapshot is false. The editor
 * is client-only, so there is no hydration mismatch to worry about there.
 */
export function useMediaQuery(query: string): boolean {
  const store = useMemo(
    () =>
      createMediaQueryStore(
        query,
        typeof window === "undefined" ? undefined : window.matchMedia.bind(window),
      ),
    [query],
  );
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
}

/** True under 768 px: the editor's phone layout. */
export function useCompactLayout(): boolean {
  return useMediaQuery(COMPACT_QUERY);
}
