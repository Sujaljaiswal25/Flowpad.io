import type { EditorStoreApi } from "../store/editor-store";

/** How often silent cursors are checked while any exist. */
export const SWEEP_INTERVAL_MS = 250;

/**
 * Fades and removes silent remote cursors. The interval runs only while the store has
 * cursors and stops for good on dispose (unmount; StrictMode mounts twice, each dispose
 * cleans up after itself).
 */
export function createCursorSweeper(store: EditorStoreApi, now: () => number = Date.now) {
  let timer: ReturnType<typeof setInterval> | undefined;

  const stop = () => {
    clearInterval(timer);
    timer = undefined;
  };

  const update = (count: number) => {
    if (count === 0) stop();
    else timer ??= setInterval(() => store.getState().sweepRemoteCursors(now()), SWEEP_INTERVAL_MS);
  };

  update(store.getState().remoteCursors.size);
  const unsubscribe = store.subscribe((state, prev) => {
    if (state.remoteCursors !== prev.remoteCursors) update(state.remoteCursors.size);
  });

  return {
    dispose() {
      unsubscribe();
      stop();
    },
  };
}
