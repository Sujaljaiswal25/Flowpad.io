import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

/** false on the server and during hydration, true after (portals need document.body). */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}
