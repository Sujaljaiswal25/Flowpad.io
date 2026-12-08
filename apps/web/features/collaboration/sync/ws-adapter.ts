import {
  canvasElementSchema,
  serverMessageSchema,
  shouldAccept,
  WS_CLOSE,
  WS_MAX_ELEMENTS_PER_MESSAGE,
  type CanvasElement,
  type ClientMessage,
  type Point,
  type Role,
  type RoomUser,
  type ServerMessage,
  type WsErrorCode,
} from "@repo/common";
import { ApiError } from "@/shared/api/api";
import { createThrottle, type Throttle } from "@/shared/lib/throttle";
import { createCursorBatcher, type CursorBatcher } from "@/shared/sync/cursor-batcher";
import {
  createFrameBatcher,
  type FrameBatcher,
  type FrameScheduler,
} from "@/shared/sync/frame-batcher";
import type { Collaborators, SyncAdapter, SyncSink, SyncStatus } from "@/shared/sync/sync-adapter";

// Signed-in canvases (LLD 6, 7.2). The ONLY code that talks to the WebSocket. The live room
// on the WS server is the source of truth: load() resolves with the first room_state.

/**
 * This user's cursor is sent at most this often (about 20 per second; the server drops
 * anything over 30). TODO(hardening): a lower rate in large rooms (each cursor_move fans out
 * to every other user). TODO(follow mode, after v1): also send the viewport.
 */
export const CURSOR_SEND_INTERVAL_MS = 50;
/** Pending local changes are sent at most this often. */
export const SEND_INTERVAL_MS = 50;
/** Well under the server's 512 KB maxPayload. */
export const MAX_MESSAGE_BYTES = 450 * 1024;
/** While offline; anything beyond is still resent by the reconnect merge. */
export const MAX_OFFLINE_PENDING = 5000;
export const RECONNECT_BASE_MS = 1000;
export const RECONNECT_MAX_MS = 15_000;
const RECONNECT_JITTER = 0.2;
/** POST /auth/ws-ticket answered 429 without a Retry-After: wait this long (plus jitter). */
export const TICKET_RATE_LIMIT_DELAY_MS = 30_000;
/** A 429 wait gets 0 to +20% on top, so rate-limited clients do not come back together. */
const RATE_LIMIT_JITTER = 0.2;
/** online / visible reconnect at once, but not more often than this (a flapping network). */
export const MIN_FORCED_RECONNECT_GAP_MS = 1000;
/**
 * Visible again after being hidden this long: the socket may be dead without a close event
 * (the machine slept and the server's 30 s heartbeat dropped it), so reconnect at once.
 */
export const STALE_AFTER_HIDDEN_MS = 60_000;
/** A ticket request that has not answered by then is abandoned (retried with backoff). */
export const TICKET_TIMEOUT_MS = 10_000;
/** From opening the socket to room_state (the server's own join timeout is 10 s). */
export const JOIN_TIMEOUT_MS = 15_000;
/** What a dead connection looks like to the browser (no close frame). */
const ABNORMAL_CLOSE = 1006;
const VIEWER_NOTICE_INTERVAL_MS = 3000;

/** `{"type":"elements_update","payload":{"elements":[` ... `]}}` plus slack. */
const ENVELOPE_BYTES = 64;

/**
 * "not_found": a 4404 while in the room (the canvas was deleted). "unavailable": a 4404 in
 * answer to a (re)join, which the server sends for a deleted canvas and a removed member
 * alike (anti-probing, LLD 6.1).
 */
export type WsFatal = "unauthenticated" | "forbidden" | "not_found" | "unavailable";

/** The part of the browser WebSocket the adapter uses (tests pass a fake). */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

const OPEN = 1;

// The browser WebSocket has the same members; its handler types are just narrower.
const browserSocket = (url: string) => new WebSocket(url) as unknown as SocketLike;

// Per page load (module state resets on a full reload): one immediate retry after a 4401.
let retried4401 = false;

/** Tests only: a fresh "page load". */
export function resetWsPageState(): void {
  retried4401 = false;
}

/**
 * Delay before reconnect attempt `attempt` (0-based): 1, 2, 4, 8, 15, 15 ... s, +-20%.
 * TODO(hardening): full jitter (random 0 to base) in large rooms: +-20% still puts about 40%
 * of 50 clients dropped together into one 100 ms window (storm scenario, LLD 12).
 */
export function reconnectDelay(attempt: number, random: () => number): number {
  const base = Math.min(RECONNECT_BASE_MS * 2 ** attempt, RECONNECT_MAX_MS);
  const factor = 1 - RECONNECT_JITTER + 2 * RECONNECT_JITTER * random();
  return Math.min(RECONNECT_MAX_MS, Math.round(base * factor));
}

const encoder = new TextEncoder();

/**
 * Wait after a ticket 429: the server's Retry-After (else 30 s), plus 0 to 20% jitter, never
 * less than 1 s. Never shortened by online or visibilitychange.
 */
export function rateLimitDelay(retryAfterMs: number | undefined, random: () => number): number {
  const base = Math.max(retryAfterMs ?? TICKET_RATE_LIMIT_DELAY_MS, 1000);
  return Math.round(base * (1 + RATE_LIMIT_JITTER * random()));
}

/** Messages of at most `maxCount` elements and about `maxBytes`; a huge element goes alone. */
export function chunkElements(
  elements: readonly CanvasElement[],
  maxCount: number = WS_MAX_ELEMENTS_PER_MESSAGE,
  maxBytes: number = MAX_MESSAGE_BYTES,
): CanvasElement[][] {
  const chunks: CanvasElement[][] = [];
  let current: CanvasElement[] = [];
  let bytes = ENVELOPE_BYTES;
  for (const element of elements) {
    const size = encoder.encode(JSON.stringify(element)).length + 1;
    if (current.length > 0 && (current.length >= maxCount || bytes + size > maxBytes)) {
      chunks.push(current);
      current = [];
      bytes = ENVELOPE_BYTES;
    }
    current.push(element);
    bytes += size;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

type LifecycleDocument = EventTarget & { readonly visibilityState: DocumentVisibilityState };

export interface WsAdapterOptions {
  canvasId: string;
  /** NEXT_PUBLIC_WS_URL (ends in /ws). */
  wsUrl: string;
  /** POST /auth/ws-ticket; a fresh ticket for every attempt. Throws ApiError. */
  getTicket(): Promise<string>;
  createSocket?(url: string): SocketLike;
  random?(): number;
  /**
   * Delay before reconnect attempt `attempt` (0-based). Defaults to `reconnectDelay` (1 to
   * 15 s); the convergence harness passes a much shorter one.
   */
  reconnectDelay?(attempt: number): number;
  /** Shorter timeouts for the convergence harness (defaults: the constants above). */
  timings?: Partial<{
    ticketTimeoutMs: number;
    joinTimeoutMs: number;
    staleAfterHiddenMs: number;
    minForcedReconnectGapMs: number;
  }>;
  /** The clock for remote cursors' lastSeen (tests pass a fake). */
  now?(): number;
  frameScheduler?: FrameScheduler;
  window?: EventTarget;
  document?: LifecycleDocument;
}

/** What the next room_state does: merge (resend local newer) or take the server copy. */
type JoinMode = "merge" | "serverWins";

/** "info" notices are polite and short-lived; "error" ones stay longer. */
export type NoticeKind = "info" | "error";

export const VIEW_ONLY_NOTICE = "You can now only view this canvas.";
export const CAN_EDIT_NOTICE = "You can now edit this canvas.";
const DISCARDED_TEXT_NOTICE = "Your unsaved text was discarded.";

const REFUSED_NOTICES: Partial<Record<WsErrorCode, string>> = {
  CANVAS_FULL: "This canvas is full (5,000 elements). Your last change was not saved.",
  FORBIDDEN: "You can only view this canvas. Your change was not saved.",
  VALIDATION_ERROR: "A change could not be saved and was undone.",
};

export class WsAdapter implements SyncAdapter {
  private readonly options: WsAdapterOptions;
  private readonly random: () => number;
  private readonly batcher: FrameBatcher;
  private readonly now: () => number;
  private readonly cursorBatcher: CursorBatcher;
  private readonly cursorThrottle: Throttle;
  /** The latest local point not sent yet. */
  private pendingCursor: Point | null = null;
  /** The laser flag that goes with `pendingCursor`. */
  private pendingLaser = false;
  /** The laser flag of the last cursor_move sent (false after a cursor_leave). */
  private sentLaser = false;
  /** A cursor_move went out since the last cursor_leave (on this connection). */
  private cursorShown = false;
  private sink: SyncSink | null = null;

  private readonly statusListeners = new Set<(status: SyncStatus) => void>();
  private readonly noticeListeners = new Set<(text: string, kind: NoticeKind) => void>();
  private readonly fatalListeners = new Set<(reason: WsFatal) => void>();
  private currentStatus: SyncStatus = "connecting";

  private started = false;
  /** Bumped on every connect and dispose; callbacks from older sockets are ignored. */
  private connectionId = 0;
  private socket: SocketLike | null = null;
  private joined = false;
  private everJoined = false;
  private hadFailure = false;
  private fatal: WsFatal | null = null;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  /** When the pending retry (retryTimer) is due. */
  private retryAt = 0;
  /** No ticket request before this (a 429's wait); online and visible never skip it. */
  private notBefore = 0;
  /** The last reconnect started by online or visibilitychange. */
  private lastForcedAt = Number.NEGATIVE_INFINITY;
  /** A ticket request is on its way (it may hang until TICKET_TIMEOUT_MS). */
  private ticketPending = false;
  /** Gives up on that request; cleared when it is abandoned, so no timer outlives it. */
  private ticketTimer: ReturnType<typeof setTimeout> | undefined;
  /** When the tab was hidden (null: visible). */
  private hiddenAt: number | null = null;
  /** From opening a socket until its room_state. */
  private joinTimer: ReturnType<typeof setTimeout> | undefined;
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private nextJoin: JoinMode = "merge";
  private role: Role | null = null;
  /** Who is online on the current connection: room_state, then user_joined / user_left. */
  private collaborators: Collaborators = new Map();
  /** The server's scene as this client knows it (room_state plus broadcasts). */
  private serverScene = new Map<string, CanvasElement>();

  /** Local changes not sent yet, latest copy per id. */
  private readonly pending = new Map<string, CanvasElement>();
  /** Per connection (reset on every join): the ack rule, LLD 6.4. */
  private sent = 0;
  private dropped = 0;
  private lastAck = 0;
  private unsaved = false;
  private cappedNotice = false;
  private lastViewerNotice = Number.NEGATIVE_INFINITY;

  private readonly firstState: Promise<CanvasElement[]>;
  private resolveFirstState: ((elements: CanvasElement[]) => void) | null = null;

  constructor(options: WsAdapterOptions) {
    this.options = options;
    this.random = options.random ?? Math.random;
    this.batcher = createFrameBatcher(
      (elements) => this.sink?.applyRemoteElements(elements),
      options.frameScheduler,
    );
    this.firstState = new Promise((resolve) => (this.resolveFirstState = resolve));
    this.now = options.now ?? Date.now;
    this.cursorBatcher = createCursorBatcher(
      (patch) => this.sink?.updateCursors(patch),
      options.frameScheduler,
    );
    this.cursorThrottle = createThrottle(this.sendPendingCursor, CURSOR_SEND_INTERVAL_MS);
  }

  get status(): SyncStatus {
    return this.currentStatus;
  }

  // Looked up when used, not in the constructor, so creating the adapter is safe anywhere.
  private get window(): EventTarget {
    return this.options.window ?? window;
  }

  private get document(): LifecycleDocument {
    return this.options.document ?? document;
  }

  attach(sink: SyncSink): void {
    this.sink = sink;
  }

  /** Connects (again, after a dispose: StrictMode) and resolves with the first room_state. */
  load(): Promise<CanvasElement[]> {
    if (!this.started && !this.fatal) {
      this.started = true;
      this.window.addEventListener("online", this.onOnline);
      this.window.addEventListener("offline", this.onOffline);
      this.window.addEventListener("pagehide", this.flushNow);
      this.document.addEventListener("visibilitychange", this.onVisibilityChange);
      void this.connect();
    }
    return this.firstState;
  }

  sendElements(elements: CanvasElement[]): void {
    if (this.role === "VIEWER") {
      this.revertViewerChange();
      return;
    }
    let capped = false;
    for (const element of elements) {
      const full = !this.joined && this.pending.size >= MAX_OFFLINE_PENDING;
      if (full && !this.pending.has(element.id)) {
        capped = true;
        continue;
      }
      this.pending.set(element.id, element);
    }
    if (capped && !this.cappedNotice) {
      this.cappedNotice = true;
      this.notice("Many changes are waiting offline. They will sync when you reconnect.");
    }
    this.unsaved = true;
    if (this.joined && this.flushTimer === undefined) {
      this.flushTimer = setTimeout(this.flushNow, SEND_INTERVAL_MS);
    }
    this.updateStatus();
  }

  /**
   * This user's pointer (scene coordinates), throttled; null when it left the canvas. Only
   * while joined: nothing is queued for later. Never touches the element queue. `laser`:
   * the laser pointer is down (PRD COL-11). A change of that flag is a stroke boundary for
   * the others, so it goes out at once instead of waiting for (or being merged by) the
   * throttle, and the next interval starts from it; that costs at most one extra message per
   * press or release.
   */
  sendCursor(point: Point | null, laser = false): void {
    if (point === null) {
      this.cursorThrottle.cancel();
      this.pendingCursor = null;
      if (this.cursorShown && this.joined) this.send({ type: "cursor_leave", payload: {} });
      this.cursorShown = false;
      this.sentLaser = false;
      return;
    }
    if (!this.joined) return;
    this.pendingCursor = point;
    this.pendingLaser = laser;
    if (laser !== this.sentLaser) this.cursorThrottle.runNow();
    else this.cursorThrottle.call();
  }

  private readonly sendPendingCursor = (): void => {
    const point = this.pendingCursor;
    this.pendingCursor = null;
    if (!point || !this.joined) return;
    const laser = this.pendingLaser;
    const payload = { x: point.x, y: point.y, ...(laser ? { laser: true } : {}) };
    this.send({ type: "cursor_move", payload });
    this.cursorShown = true;
    this.sentLaser = laser;
  };

  subscribeStatus(listener: (status: SyncStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  /** Short messages for the user (refused changes, offline queue full, role changes). */
  subscribeNotice(listener: (text: string, kind: NoticeKind) => void): () => void {
    this.noticeListeners.add(listener);
    return () => this.noticeListeners.delete(listener);
  }

  /** The adapter stopped for good: sign in again, no access, or the canvas is gone. */
  subscribeFatal(listener: (reason: WsFatal) => void): () => void {
    this.fatalListeners.add(listener);
    return () => this.fatalListeners.delete(listener);
  }

  /** For the beforeunload warning: local changes the server has not confirmed. */
  hasUnsavedChanges(): boolean {
    return this.unsaved || this.pending.size > 0;
  }

  dispose(): void {
    this.flushNow();
    this.started = false;
    this.connectionId++;
    this.closeSocket();
    this.joined = false;
    clearTimeout(this.retryTimer);
    clearTimeout(this.flushTimer);
    clearTimeout(this.joinTimer);
    clearTimeout(this.ticketTimer);
    this.retryTimer = undefined;
    this.flushTimer = undefined;
    this.joinTimer = undefined;
    this.ticketTimer = undefined;
    this.batcher.dispose();
    this.resetCursors();
    this.window.removeEventListener("online", this.onOnline);
    this.window.removeEventListener("offline", this.onOffline);
    this.window.removeEventListener("pagehide", this.flushNow);
    this.document.removeEventListener("visibilitychange", this.onVisibilityChange);
  }

  // ---- connection ----

  private timing(name: keyof NonNullable<WsAdapterOptions["timings"]>, fallback: number) {
    return this.options.timings?.[name] ?? fallback;
  }

  private async connect(): Promise<void> {
    clearTimeout(this.retryTimer);
    clearTimeout(this.joinTimer);
    clearTimeout(this.ticketTimer);
    this.retryTimer = undefined;
    this.joinTimer = undefined;
    this.ticketTimer = undefined;
    if (!this.started || this.fatal) return;
    const id = ++this.connectionId;
    this.closeSocket();
    this.joined = false;
    this.clearCollaborators();
    this.resetCursors();
    this.updateStatus();

    let ticket: string;
    this.ticketPending = true;
    try {
      // A request that never answers (a stalled network after a sleep) is abandoned.
      ticket = await Promise.race([
        this.options.getTicket(),
        new Promise<never>((_, reject) => {
          this.ticketTimer = setTimeout(
            () => reject(new ApiError("NETWORK_ERROR", 0, "The ticket request timed out.")),
            this.timing("ticketTimeoutMs", TICKET_TIMEOUT_MS),
          );
        }),
      ]);
    } catch (error) {
      if (id !== this.connectionId) return;
      if (error instanceof ApiError && error.status === 401) {
        this.stop("unauthenticated");
        return;
      }
      if (error instanceof ApiError && error.status === 429) {
        const wait = rateLimitDelay(error.retryAfterMs, this.random);
        this.notBefore = Date.now() + wait;
        this.scheduleReconnect(wait);
        return;
      }
      this.scheduleReconnect();
      return;
    } finally {
      if (id === this.connectionId) {
        clearTimeout(this.ticketTimer);
        this.ticketTimer = undefined;
        this.ticketPending = false;
      }
    }
    if (id !== this.connectionId) return;

    const url = `${this.options.wsUrl}?ticket=${encodeURIComponent(ticket)}`;
    const socket = (this.options.createSocket ?? browserSocket)(url);
    this.socket = socket;
    // A socket that never opens or never answers the join (a black-holed network).
    this.joinTimer = setTimeout(
      () => {
        this.joinTimer = undefined;
        if (id !== this.connectionId || this.joined) return;
        this.closeSocket();
        this.onClose(ABNORMAL_CLOSE);
      },
      this.timing("joinTimeoutMs", JOIN_TIMEOUT_MS),
    );
    socket.onopen = () => {
      if (id !== this.connectionId) return;
      this.send({ type: "join_room", payload: { canvasId: this.options.canvasId } });
    };
    socket.onmessage = (event) => {
      if (id === this.connectionId) this.onMessage(event.data);
    };
    socket.onclose = (event) => {
      if (id === this.connectionId) this.onClose(event.code);
    };
    // A close event always follows an error.
    socket.onerror = () => undefined;
  }

  /** Detaches the current socket (its events are ignored from now on) and closes it. */
  private closeSocket(): void {
    const socket = this.socket;
    if (!socket) return;
    this.socket = null;
    socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
    if (socket.readyState <= OPEN) socket.close(WS_CLOSE.NORMAL, "Client closed.");
  }

  private scheduleReconnect(minDelayMs = 0): void {
    this.hadFailure = true;
    const backoff = this.options.reconnectDelay
      ? this.options.reconnectDelay(this.attempt)
      : reconnectDelay(this.attempt, this.random);
    const delay = Math.max(minDelayMs, backoff, this.notBefore - Date.now());
    this.attempt++;
    this.armRetry(delay);
    this.updateStatus();
  }

  private armRetry(delay: number): void {
    clearTimeout(this.retryTimer);
    this.retryAt = Date.now() + delay;
    this.retryTimer = setTimeout(() => void this.connect(), delay);
  }

  /**
   * online, or the tab became visible: skip the rest of the backoff. `force`: also when the
   * socket still looks open (after a sleep it can be dead without a close event), or a
   * ticket request or handshake started on the old network may hang. Never before a 429's
   * wait, and at most once per MIN_FORCED_RECONNECT_GAP_MS (a flapping network).
   */
  private reconnectSoon(force: boolean): void {
    if (!this.started || this.fatal) return;
    const waiting = this.retryTimer !== undefined;
    if (!waiting && !(force && (this.socket || this.ticketPending))) return;
    const now = Date.now();
    const gap = this.timing("minForcedReconnectGapMs", MIN_FORCED_RECONNECT_GAP_MS);
    const at = Math.max(this.notBefore, this.lastForcedAt + gap);
    if (now >= at) {
      this.lastForcedAt = now;
      void this.connect();
    } else if (waiting && this.retryAt > at) {
      this.armRetry(at - now);
    }
    // Not waiting and too soon: this attempt came from a forced reconnect moments ago.
  }

  private readonly onOnline = (): void => this.reconnectSoon(true);

  /** The browser says the network is gone: offline at once, every edit kept for later. */
  private readonly onOffline = (): void => {
    if (!this.started || this.fatal || !this.socket) return;
    this.connectionId++;
    this.closeSocket();
    this.onClose(ABNORMAL_CLOSE);
  };

  private readonly onVisibilityChange = (): void => {
    if (this.document.visibilityState === "hidden") {
      this.hiddenAt ??= Date.now();
      this.flushNow();
      return;
    }
    const hiddenFor = this.hiddenAt === null ? 0 : Date.now() - this.hiddenAt;
    this.hiddenAt = null;
    this.reconnectSoon(hiddenFor >= this.timing("staleAfterHiddenMs", STALE_AFTER_HIDDEN_MS));
  };

  /** Reconnects at once (new ticket) so the next room_state re-syncs this client. */
  private resync(mode: JoinMode): void {
    if (mode === "serverWins") this.nextJoin = "serverWins";
    void this.connect();
  }

  private stop(reason: WsFatal): void {
    this.fatal = reason;
    this.connectionId++;
    this.closeSocket();
    this.joined = false;
    this.clearCollaborators();
    this.resetCursors();
    clearTimeout(this.retryTimer);
    clearTimeout(this.flushTimer);
    clearTimeout(this.joinTimer);
    clearTimeout(this.ticketTimer);
    this.retryTimer = undefined;
    this.flushTimer = undefined;
    this.joinTimer = undefined;
    this.ticketTimer = undefined;
    this.hadFailure = true;
    this.updateStatus();
    for (const listener of this.fatalListeners) listener(reason);
  }

  private onClose(code: number): void {
    const wasJoined = this.joined;
    clearTimeout(this.joinTimer);
    this.joinTimer = undefined;
    this.socket = null;
    this.joined = false;
    // Offline: only the current user is shown (the header adds them); room_state rebuilds.
    this.clearCollaborators();
    this.resetCursors();
    this.batcher.flush();
    if (code === WS_CLOSE.UNAUTHORIZED) {
      // A valid session can still meet a stale ticket: one immediate retry per page load.
      if (retried4401) this.stop("unauthenticated");
      else {
        retried4401 = true;
        void this.connect();
      }
      return;
    }
    if (code === WS_CLOSE.FORBIDDEN) return this.stop("forbidden");
    // At a (re)join the server answers "deleted" and "removed" alike; in the room, a deletion.
    if (code === WS_CLOSE.NOT_FOUND) return this.stop(wasJoined ? "not_found" : "unavailable");
    this.scheduleReconnect();
  }

  // ---- messages ----

  private send(message: ClientMessage): void {
    if (this.socket?.readyState === OPEN) this.socket.send(JSON.stringify(message));
  }

  private onMessage(data: unknown): void {
    let parsed;
    try {
      parsed = serverMessageSchema.safeParse(JSON.parse(String(data)));
    } catch {
      return;
    }
    if (!parsed.success) {
      console.warn("Ignoring an invalid message from the WS server.");
      return;
    }
    const message: ServerMessage = parsed.data;
    switch (message.type) {
      case "room_state":
        this.onRoomUsers(message.payload.users);
        return this.onRoomState(message.payload.elements, message.payload.role);
      case "elements_update":
        for (const element of message.payload.elements) {
          if (shouldAccept(this.serverScene.get(element.id), element)) {
            this.serverScene.set(element.id, element);
          }
        }
        this.batcher.push(message.payload.elements);
        return;
      case "saved":
        this.lastAck = message.payload.ack;
        this.updateStatus();
        return;
      case "error":
        return this.onServerError(message.payload.code);
      case "user_joined": {
        const { userId, name, color } = message.payload;
        const next = new Map(this.collaborators);
        next.set(userId, { name, color });
        return this.setCollaborators(next);
      }
      case "cursor_update": {
        const { userId, x, y, laser } = message.payload;
        const cursor = { x, y, lastSeen: this.now(), stale: false };
        this.cursorBatcher.push(userId, laser ? { ...cursor, laser: true } : cursor);
        return;
      }
      case "cursor_left":
        return this.removeCursor(message.payload.userId);
      case "user_left": {
        this.removeCursor(message.payload.userId);
        if (!this.collaborators.has(message.payload.userId)) return;
        const next = new Map(this.collaborators);
        next.delete(message.payload.userId);
        return this.setCollaborators(next);
      }
      case "role_changed":
        return this.onRoleChanged(message.payload.role);
    }
  }

  // ---- role ----

  /**
   * The owner changed this user's role. A downgrade to VIEWER makes the store read-only at
   * once (it cancels any gesture), drops the unsent queue and reconnects with the server copy
   * winning: a fresh room_state also covers changes of ours the server took before the
   * downgrade, and refusals of messages still in flight arrive on the old, ignored socket.
   */
  private onRoleChanged(role: Role): void {
    if (role === this.role) return;
    const downgrade = role === "VIEWER";
    if (downgrade) {
      this.pending.clear();
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
      this.unsaved = false;
    }
    this.applyRole(role);
    if (downgrade) this.resync("serverWins");
    this.updateStatus();
  }

  /** The role from room_state or role_changed into the store; a notice when it changed. */
  private applyRole(role: Role): void {
    const previous = this.role;
    this.role = role;
    const change = this.sink?.setRole(role);
    if (previous === null || previous === role) return;
    if (role === "VIEWER") {
      if (change?.discardedText) this.notice(`${VIEW_ONLY_NOTICE} ${DISCARDED_TEXT_NOTICE}`);
      else this.notice(VIEW_ONLY_NOTICE, "info");
    } else if (previous === "VIEWER") {
      this.notice(CAN_EDIT_NOTICE, "info");
    }
  }

  // ---- presence ----

  /** room_state replaces the whole list (a reconnect leaves no stale users). */
  private onRoomUsers(users: RoomUser[]): void {
    this.setCollaborators(
      new Map(users.map(({ userId, name, color }) => [userId, { name, color }])),
    );
  }

  private setCollaborators(next: Collaborators): void {
    this.collaborators = next;
    this.sink?.setCollaborators(next);
  }

  private clearCollaborators(): void {
    if (this.collaborators.size > 0) this.setCollaborators(new Map());
  }

  /** Removes a remote cursor at once (also a point still waiting for the next frame). */
  private removeCursor(userId: string): void {
    this.cursorBatcher.drop(userId);
    this.sink?.updateCursors(new Map([[userId, null]]));
  }

  /** Not connected: no remote cursors, and nothing of ours pending or shown. */
  private resetCursors(): void {
    this.cursorBatcher.dispose();
    this.sink?.clearCursors();
    this.cursorThrottle.cancel();
    this.pendingCursor = null;
    this.pendingLaser = false;
    this.sentLaser = false;
    this.cursorShown = false;
  }

  private onRoomState(elements: CanvasElement[], role: Role): void {
    clearTimeout(this.joinTimer);
    this.joinTimer = undefined;
    this.joined = true;
    this.everJoined = true;
    this.hadFailure = false;
    this.attempt = 0;
    this.sent = 0;
    this.dropped = 0;
    this.lastAck = 0;
    this.applyRole(role);
    this.serverScene = new Map(elements.map((element) => [element.id, element]));
    const mode = this.nextJoin;
    this.nextJoin = "merge";

    if (this.resolveFirstState) {
      // First join: the editor hydrates from this; there is nothing local to merge.
      const resolve = this.resolveFirstState;
      this.resolveFirstState = null;
      resolve(elements);
    } else if (mode === "serverWins" || role === "VIEWER") {
      this.batcher.dispose();
      this.pending.clear();
      this.sink?.replaceElements(elements);
    } else {
      this.batcher.flush();
      this.sink?.applyRemoteElements(elements);
      // Resend every local element the server copy does not beat (newer, or unknown there).
      for (const local of this.sink?.getElements().values() ?? []) {
        if (shouldAccept(this.serverScene.get(local.id), local)) {
          this.pending.set(local.id, local);
        }
      }
    }
    this.flushNow();
    this.updateStatus();
  }

  private onServerError(code: WsErrorCode): void {
    const refused = REFUSED_NOTICES[code];
    if (code === "REMOVED") {
      // Removed from the canvas (or left in another tab): the 4403 close follows. Stop now,
      // so no re-sync reconnects and meets a 4404 ("deleted") instead.
      this.pending.clear();
      this.unsaved = false;
      this.stop("forbidden");
      return;
    }
    if (code === "RATE_LIMITED") {
      this.dropped++;
      this.resync("merge");
    } else if (refused) {
      this.dropped++;
      this.notice(refused);
      this.resync("serverWins");
    } else {
      console.warn(`WS server error ${code}`);
    }
    this.updateStatus();
  }

  // ---- sending ----

  /** Sends every pending change now (if joined), in chunks. */
  private readonly flushNow = (): void => {
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    if (!this.joined || this.socket?.readyState !== OPEN || this.pending.size === 0) {
      this.updateStatus();
      return;
    }
    const stored = this.sink?.getElements();
    const outgoing: CanvasElement[] = [];
    for (const element of this.pending.values()) {
      // A newer copy (a remote update) reached the store after this was queued.
      const current = stored?.get(element.id);
      if (current && current !== element && shouldAccept(element, current)) continue;
      if (!canvasElementSchema.safeParse(element).success) {
        console.warn("Not sending an element that fails the schema.");
        continue;
      }
      outgoing.push(element);
    }
    this.pending.clear();
    for (const chunk of chunkElements(outgoing)) {
      this.send({ type: "elements_update", payload: { elements: chunk } });
      this.sent++;
    }
    this.updateStatus();
  };

  /**
   * Viewers never send: everything is dropped. The store does not commit for a viewer, so
   * this is defense in depth: the server copy comes back, with a notice (not every frame).
   */
  private revertViewerChange(): void {
    const now = Date.now();
    if (now - this.lastViewerNotice >= VIEWER_NOTICE_INTERVAL_MS) {
      this.lastViewerNotice = now;
      this.notice(REFUSED_NOTICES.FORBIDDEN ?? "");
    }
    // After the commit that called us has finished updating the store.
    queueMicrotask(() => {
      this.batcher.flush();
      this.sink?.replaceElements([...this.serverScene.values()]);
    });
  }

  // ---- status ----

  /**
   * saving / saved by the ack rule (LLD 6.4): saved only when nothing is queued and the
   * server's ack equals the messages sent minus the ones it refused on this connection.
   */
  private updateStatus(): void {
    let status: SyncStatus;
    if (!this.joined) status = this.everJoined || this.hadFailure ? "offline" : "connecting";
    else if (
      this.pending.size > 0 ||
      this.flushTimer !== undefined ||
      this.lastAck !== this.sent - this.dropped
    ) {
      status = "saving";
    } else status = "saved";
    if (status === "saved") this.unsaved = false;
    if (status === this.currentStatus) return;
    this.currentStatus = status;
    for (const listener of this.statusListeners) listener(status);
  }

  private notice(text: string, kind: NoticeKind = "error"): void {
    for (const listener of this.noticeListeners) listener(text, kind);
  }
}
