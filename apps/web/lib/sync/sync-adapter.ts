import type { CanvasElement } from "@repo/common";

// Hides where committed changes go (LLD 7.2): LocalAdapter for guests, WsAdapter for
// signed-in users. The editor only talks to this interface, never to the WebSocket.

export type SyncStatus = "connecting" | "saving" | "saved" | "offline";

export interface SyncAdapter {
  /** The initial scene. */
  load(): Promise<CanvasElement[]>;
  /** Committed elements (already bumped), including tombstones. */
  sendElements(elements: CanvasElement[]): void;
  readonly status: SyncStatus;
  /** Returns an unsubscribe function. */
  subscribeStatus(listener: (status: SyncStatus) => void): () => void;
  /** Flushes pending work and releases listeners. */
  dispose(): void;
}
