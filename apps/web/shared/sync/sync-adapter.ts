import type { CanvasElement, Point, Role } from "@repo/common";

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

/** Another user's pointer (scene coordinates). Never committed, never in history. */
export interface RemoteCursor {
  x: number;
  y: number;
  /** When the last update arrived (ms, the adapter's clock). */
  lastSeen: number;
  /** No update for CURSOR_STALE_MS: drawn fading out, removed soon after. */
  stale: boolean;
  /** Set (true) only while that user's laser pointer is down (PRD COL-11). */
  laser?: true;
}

export type RemoteCursors = ReadonlyMap<string, RemoteCursor>;

/** By user id: a new point, or null to remove that user's cursor. */
export type CursorPatch = ReadonlyMap<string, RemoteCursor | null>;

/** What an adapter may do to the editor store (remote changes only, never commit). */
export interface SyncSink {
  /** Remote elements: shouldAccept, activeIds skipped, no bump, no history, not sent. */
  applyRemoteElements(elements: readonly CanvasElement[]): void;
  getElements(): ReadonlyMap<string, CanvasElement>;
  /** The server copy wins: replaces the scene as given. */
  replaceElements(elements: readonly CanvasElement[]): void;
  /** Sets role and canEdit; on a downgrade, reports whether an open text edit was discarded. */
  setRole(role: Role | null): { discardedText: boolean };
  /** Everyone online in the room (empty while not connected). */
  setCollaborators(collaborators: Collaborators): void;
  /** Remote cursors, batched per frame; null entries remove at once. */
  updateCursors(patch: CursorPatch): void;
  clearCursors(): void;
}

export interface SyncAdapter {
  /** Called once with the store, before load(). Adapters that only save may ignore it. */
  attach?(sink: SyncSink): void;
  /** The initial scene. */
  load(): Promise<CanvasElement[]>;
  /** Committed elements (already bumped), including tombstones. */
  sendElements(elements: CanvasElement[]): void;
  /**
   * This user's pointer in scene coordinates, or null when it left the canvas. `laser`: the
   * laser pointer is down, so the others draw its trail (PRD COL-11).
   */
  sendCursor?(point: Point | null, laser?: boolean): void;
  readonly status: SyncStatus;
  /** Returns an unsubscribe function. */
  subscribeStatus(listener: (status: SyncStatus) => void): () => void;
  /**
   * Guests only: the browser's storage is full. Called once, then not again until a save has
   * succeeded. Returns an unsubscribe function.
   */
  subscribeStorageFull?(listener: () => void): () => void;
  /** Flushes pending work and releases listeners. */
  dispose(): void;
}
