import type { CanvasElement, Role } from "@repo/common";

// Hides where committed changes go (LLD 7.2): LocalAdapter for guests, WsAdapter for
// signed-in users. The editor only talks to this interface, never to the WebSocket.

export type SyncStatus = "connecting" | "saving" | "saved" | "offline";

/** Someone online in the room (presence, LLD 6.4). */
export interface Collaborator {
  name: string;
  color: string;
}

/** By user id, in join order. Replaced as a whole on every change. */
export type Collaborators = ReadonlyMap<string, Collaborator>;

/** What an adapter may do to the editor store (remote changes only, never commit). */
export interface SyncSink {
  /** Remote elements: shouldAccept, activeIds skipped, no bump, no history, not sent. */
  applyRemoteElements(elements: readonly CanvasElement[]): void;
  getElements(): ReadonlyMap<string, CanvasElement>;
  /** The server copy wins: replaces the scene as given. */
  replaceElements(elements: readonly CanvasElement[]): void;
  setRole(role: Role | null): void;
  /** Everyone online in the room (empty while not connected). */
  setCollaborators(collaborators: Collaborators): void;
}

export interface SyncAdapter {
  /** Called once with the store, before load(). Adapters that only save may ignore it. */
  attach?(sink: SyncSink): void;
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
