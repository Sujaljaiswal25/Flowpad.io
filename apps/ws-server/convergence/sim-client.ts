import {
  createElement,
  getAnchorPoint,
  isBindable,
  shouldAccept,
  type CanvasElement,
  type Role,
} from "@repo/common";
import { WebSocket } from "ws";
import {
  createEditorStore,
  type EditorStoreApi,
} from "../../web/features/editor/store/editor-store";
import { FILL_COLORS, STROKE_COLORS } from "../../web/features/editor/lib/style-options";
import { canHoldText } from "../../web/features/editor/lib/text-edit";
import type { SyncSink, SyncStatus } from "../../web/shared/sync/sync-adapter";
import { createSyncSink } from "../../web/features/editor/sync/sync-sink";
import {
  WsAdapter,
  type SocketLike,
  type WsAdapterOptions,
  type WsFatal,
} from "../../web/features/collaboration/sync/ws-adapter";
import { fakeMeasure } from "../../web/shared/test/fake-measure";
import type { Rng } from "./prng.js";
import type { Trace } from "./trace.js";

// One simulated user: the REAL editor store and the REAL WsAdapter over a real `ws` socket
// (through its chaos proxy). Edits go through the store's own actions; gestures span time.
// Everything the invariants need is recorded here.

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One element copy this client handed to its adapter (a local commit). */
export interface CommitRecord {
  t: number;
  id: string;
  version: number;
  versionNonce: number;
  isDeleted: boolean;
  /** The action that made it ("move", "undo", ...). */
  cause: string;
  /** The role in this client's store, and in the database, when it committed. */
  storeRole: Role | null;
  dbRole: Role | null;
  /** The stored copy just before the commit (undefined: new element). */
  prevDeleted: boolean | undefined;
  /** It was in activeIds (a gesture) just before the commit. */
  wasActive: boolean;
  /** A remote tombstone for it was held back by activeIds during this gesture. */
  heldTombstone: boolean;
  /** The highest remote version held back for it during this gesture (rule 18). */
  heldMaxVersion: number | null;
}

export interface VersionDrop {
  t: number;
  id: string;
  from: number;
  to: number;
  /** During a documented server-wins reset (replaceElements). */
  inReset: boolean;
}

export type SimClientOptions = {
  index: number;
  userId: string;
  canvasId: string;
  proxyUrl: string;
  rng: Rng;
  trace: Trace;
  dbRole(): Role | null;
  onStatus(client: SimClient, status: SyncStatus): void;
  /** POST /auth/ws-ticket as the scenario models it (one-time tickets, injected faults). */
  getTicket(): Promise<string>;
  /** The production backoff (1 to 15 s) instead of the harness's short one (storm). */
  realBackoff?: boolean;
  /** Adapter timeouts; omitted ones are the production values. */
  adapterTimings?: WsAdapterOptions["timings"];
  /** The wait between actions (ms). */
  pauseRange?: [number, number];
};

/** The harness's adapter timeouts, scaled like its short backoff (production: 10 / 15 / 60 s). */
export const HARNESS_ADAPTER_TIMINGS: NonNullable<WsAdapterOptions["timings"]> = {
  ticketTimeoutMs: 2000,
  joinTimeoutMs: 4000,
  staleAfterHiddenMs: 1500,
};

class TracedAdapter extends WsAdapter {
  onSend: ((elements: CanvasElement[]) => void) | null = null;
  override sendElements(elements: CanvasElement[]): void {
    this.onSend?.(elements);
    super.sendElements(elements);
  }
}

const STROKES = STROKE_COLORS.map((option) => option.value);
const FILLS = FILL_COLORS.map((option) => option.value);
const SHAPES = ["rectangle", "ellipse", "diamond"] as const;
const MAX_LIVE = 150;

export class SimClient {
  readonly index: number;
  readonly userId: string;
  readonly store: EditorStoreApi;
  readonly adapter: TracedAdapter;
  readonly commits: CommitRecord[] = [];
  readonly resets: number[] = [];
  readonly versionDrops: VersionDrop[] = [];
  readonly statuses: { t: number; status: SyncStatus }[] = [];
  fatal: { t: number; reason: WsFatal } | null = null;
  /** Remote updates that would have won but were held back by activeIds. */
  heldBack = 0;
  heldBackTombstones = 0;
  actions = 0;
  gestureSteps = 0;
  removed = false;
  /** start() was called (spare clients start later, or never). */
  started = false;
  /** Asleep or closed: the activity loop makes no edits. */
  idle = false;
  /** When each ticket was requested (ms since the run started). */
  readonly ticketRequests: number[] = [];
  /** The browser lifecycle the adapter listens to (online/offline, visibilitychange). */
  private readonly win = new EventTarget();
  private readonly doc = Object.assign(new EventTarget(), {
    visibilityState: "visible" as DocumentVisibilityState,
  });

  private readonly rng: Rng;
  private readonly trace: Trace;
  private readonly options: SimClientOptions;
  private action = "idle";
  private inReset = false;
  private lastPrev: { elements: ReadonlyMap<string, CanvasElement>; active: ReadonlySet<string> } =
    { elements: new Map(), active: new Set() };
  private readonly maxSeen = new Map<string, number>();
  /** Ids whose remote tombstone is being held back by the current gesture. */
  private readonly heldTombIds = new Set<string>();
  /** Highest remote version held back per id during the current gesture. */
  private readonly heldVersions = new Map<string, number>();
  private readonly unsubscribe: () => void;

  constructor(options: SimClientOptions) {
    this.options = options;
    this.index = options.index;
    this.userId = options.userId;
    this.rng = options.rng;
    this.trace = options.trace;
    this.adapter = new TracedAdapter({
      canvasId: options.canvasId,
      wsUrl: options.proxyUrl,
      getTicket: () => {
        this.ticketRequests.push(this.trace.now());
        return options.getTicket();
      },
      // Like a browser: closing a socket that is still connecting fires error and close
      // events; in `ws` an 'error' with no listener would throw.
      createSocket: (url) => {
        const socket = new WebSocket(url);
        socket.on("error", () => undefined);
        return socket as unknown as SocketLike;
      },
      random: () => this.rng.next(),
      ...(options.realBackoff
        ? {}
        : {
            reconnectDelay: (attempt: number) =>
              Math.min(400, 40 * 2 ** attempt) + this.rng.int(20),
          }),
      timings: options.adapterTimings,
      frameScheduler: {
        schedule: (callback) => setTimeout(callback, 8) as unknown as number,
        cancel: (id) => clearTimeout(id),
      },
      window: this.win,
      document: this.doc,
    });
    this.store = createEditorStore(this.adapter, { measureText: fakeMeasure, waitForLoad: true });
    this.adapter.onSend = (elements) => this.recordSend(elements);
    this.adapter.attach(this.instrumentedSink(createSyncSink(this.store)));
    this.adapter.subscribeStatus((status) => {
      this.statuses.push({ t: this.trace.now(), status });
      this.trace.add("status", this.index, status);
      options.onStatus(this, status);
    });
    this.adapter.subscribeNotice((text) => this.trace.add("notice", this.index, text));
    this.adapter.subscribeFatal((reason) => {
      this.fatal = { t: this.trace.now(), reason };
      this.trace.add("fatal", this.index, reason);
    });
    this.unsubscribe = this.store.subscribe((state, prev) => {
      this.lastPrev = { elements: prev.elements, active: prev.activeIds };
      for (const id of this.heldTombIds) if (!state.activeIds.has(id)) this.heldTombIds.delete(id);
      for (const id of this.heldVersions.keys()) {
        if (!state.activeIds.has(id)) this.heldVersions.delete(id);
      }
      if (state.elements === prev.elements) return;
      for (const [id, element] of state.elements) {
        const max = this.maxSeen.get(id) ?? 0;
        if (element.version < max) {
          const drop = {
            t: this.trace.now(),
            id,
            from: max,
            to: element.version,
            inReset: this.inReset,
          };
          this.versionDrops.push(drop);
          this.trace.add("versionDrop", this.index, drop);
          // Each drop is reported once; a documented reset is the new baseline.
          this.maxSeen.set(id, element.version);
        } else if (element.version > max) this.maxSeen.set(id, element.version);
      }
    });
  }

  async start(): Promise<void> {
    this.started = true;
    const elements = await this.adapter.load();
    if (!this.store.getState().loaded) this.store.getState().hydrate(elements);
  }

  dispose(): void {
    this.unsubscribe();
    this.adapter.dispose();
  }

  /** Closes the connection like a closed tab, keeping the store (reconnect() later). */
  disconnect(): void {
    this.adapter.dispose();
  }

  /** Opens again after disconnect(): the room_state merges like any reconnect. */
  reconnect(): void {
    void this.adapter.load();
  }

  get role(): Role | null {
    return this.store.getState().role;
  }

  // ---- the browser lifecycle (task 4.7) ----

  goOffline(): void {
    this.trace.add("lifecycle", this.index, "offline");
    this.win.dispatchEvent(new Event("offline"));
  }

  goOnline(): void {
    this.trace.add("lifecycle", this.index, "online");
    this.win.dispatchEvent(new Event("online"));
  }

  setVisible(visible: boolean): void {
    this.trace.add("lifecycle", this.index, visible ? "visible" : "hidden");
    this.doc.visibilityState = visible ? "visible" : "hidden";
    this.doc.dispatchEvent(new Event("visibilitychange"));
  }

  /** Local changes not sent yet (the bounded offline queue). */
  pendingCount(): number {
    return (this.adapter as unknown as { pending: Map<string, unknown> }).pending.size;
  }

  private instrumentedSink(sink: SyncSink): SyncSink {
    return {
      ...sink,
      applyRemoteElements: (elements) => {
        const { activeIds, elements: stored } = this.store.getState();
        for (const element of elements) {
          if (activeIds.has(element.id) && shouldAccept(stored.get(element.id), element)) {
            this.heldBack++;
            this.heldVersions.set(
              element.id,
              Math.max(element.version, this.heldVersions.get(element.id) ?? 0),
            );
            if (element.isDeleted) {
              this.heldBackTombstones++;
              this.heldTombIds.add(element.id);
            }
            this.trace.add("heldBack", this.index, {
              id: element.id,
              version: element.version,
              isDeleted: element.isDeleted,
            });
          }
        }
        sink.applyRemoteElements(elements);
      },
      replaceElements: (elements) => {
        this.resets.push(this.trace.now());
        this.trace.add("serverWinsReset", this.index, { elements: elements.length });
        this.inReset = true;
        try {
          sink.replaceElements(elements);
        } finally {
          this.inReset = false;
        }
      },
    };
  }

  private recordSend(elements: CanvasElement[]): void {
    const t = this.trace.now();
    const { role } = this.store.getState();
    for (const element of elements) {
      const prev = this.lastPrev.elements.get(element.id);
      this.commits.push({
        t,
        id: element.id,
        version: element.version,
        versionNonce: element.versionNonce,
        isDeleted: element.isDeleted,
        cause: this.action,
        storeRole: role,
        dbRole: this.options.dbRole(),
        prevDeleted: prev?.isDeleted,
        wasActive: this.lastPrev.active.has(element.id),
        heldTombstone: this.heldTombIds.has(element.id),
        heldMaxVersion: this.heldVersions.get(element.id) ?? null,
      });
    }
    this.trace.add("commit", this.index, {
      cause: this.action,
      elements: elements.map((e) => `${e.id}@${e.version}${e.isDeleted ? "x" : ""}`),
    });
  }

  // ---- the edit mix ----

  private live(): CanvasElement[] {
    return [...this.store.getState().elements.values()].filter((e) => !e.isDeleted);
  }

  /** About 30% of the time the shared "hot" element every client edits; else any live one. */
  private target(filter: (element: CanvasElement) => boolean = () => true) {
    const live = this.live().filter(filter);
    if (live.length === 0) return undefined;
    if (this.rng.chance(0.3)) return [...live].sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    return this.rng.pick(live);
  }

  private begin(action: string, data?: unknown) {
    this.action = action;
    this.actions++;
    this.trace.add("action", this.index, { action, ...((data as object) ?? {}) });
  }

  /** One random action; gestures take tens to hundreds of ms. */
  async act(): Promise<void> {
    const state = () => this.store.getState();
    const roll = this.rng.int(100);
    try {
      if (roll < 10) return this.create();
      if (roll < 16) return this.createArrow();
      if (roll < 32) return await this.move();
      if (roll < 40) return await this.resize();
      if (roll < 48) return await this.editText();
      if (roll < 58) {
        const el = this.target();
        if (!el) return;
        this.begin("restyle", { id: el.id });
        state().setSelection([el.id]);
        const patch = this.rng.chance(0.5)
          ? { strokeColor: this.rng.pick(STROKES) }
          : { fillColor: this.rng.pick(FILLS) };
        state().applyStylePatch(patch);
        return;
      }
      if (roll < 64) {
        const el = this.target();
        if (!el) return;
        this.begin("reorder", { id: el.id });
        state().setSelection([el.id]);
        state().reorderSelected(this.rng.pick(["front", "back", "forward", "backward"] as const));
        return;
      }
      if (roll < 73) {
        const el = this.target();
        if (!el) return;
        this.begin("delete", { id: el.id });
        state().setSelection([el.id]);
        state().deleteSelected();
        return;
      }
      if (roll < 82) {
        this.begin("undo");
        state().undo();
        return;
      }
      if (roll < 88) {
        this.begin("redo");
        state().redo();
        return;
      }
      if (roll < 94) {
        const live = this.live();
        if (live.length === 0 || live.length > MAX_LIVE) return;
        const count = Math.min(live.length, this.rng.range(2, 5));
        const source = Array.from({ length: count }, () => this.rng.pick(live));
        this.begin("paste", { count });
        state().pasteIntoScene(source, { x: this.rng.range(10, 60), y: this.rng.range(10, 60) });
        return;
      }
      // Also tries edits a viewer must not make; the store refuses them.
      this.begin("commit-raw");
      const el = this.target();
      if (el) state().commit([{ ...el, x: el.x + 1 }], { history: true });
    } finally {
      this.action = "idle";
    }
  }

  private create() {
    if (this.live().length > MAX_LIVE) return;
    const type = this.rng.chance(0.2) ? "text" : this.rng.pick(SHAPES);
    const element = createElement({
      type,
      x: this.rng.range(0, 800),
      y: this.rng.range(0, 600),
      width: this.rng.range(40, 160),
      height: type === "text" ? 25 : this.rng.range(30, 120),
      ...(type === "text" ? { text: "hello" } : {}),
    } as never) as CanvasElement;
    this.begin("create", { id: element.id, type });
    this.store.getState().commit([element], { history: true });
  }

  /** A new arrow bound to two live shapes (moving them later moves it in the same commit). */
  private createArrow() {
    const shapes = this.live().filter(isBindable);
    if (shapes.length < 2 || this.live().length > MAX_LIVE) return;
    const a = this.rng.pick(shapes);
    const b = this.rng.pick(shapes.filter((s) => s.id !== a.id));
    const start = getAnchorPoint(a, [0.5, 0.5]);
    const end = getAnchorPoint(b, [0.5, 0.5]);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const arrow = createElement({
      type: "arrow",
      x: start.x,
      y: start.y,
      width: Math.abs(dx),
      height: Math.abs(dy),
      points: [
        [0, 0],
        [dx, dy],
      ],
      startBinding: { elementId: a.id, anchor: [0.5, 0.5] },
      endBinding: { elementId: b.id, anchor: [0.5, 0.5] },
      endArrowhead: "arrow",
    } as never) as CanvasElement;
    this.begin("createArrow", { id: arrow.id, from: a.id, to: b.id });
    this.store.getState().commit([arrow], { history: true });
  }

  /** beginMove, several updateMove over time, endMove (or Escape now and then). */
  private async move() {
    const el = this.target();
    if (!el) return;
    this.begin("move", { id: el.id });
    const s = this.store.getState();
    s.setSelection([el.id]);
    s.beginMove([el.id], { duplicate: this.rng.chance(0.1) });
    const steps = this.rng.range(3, 6);
    let dx = 0;
    let dy = 0;
    for (let i = 0; i < steps; i++) {
      await sleep(this.rng.range(15, 45));
      dx += this.rng.range(-20, 20);
      dy += this.rng.range(-20, 20);
      this.action = "move";
      this.store.getState().updateMove({ dx, dy });
      this.gestureSteps++;
    }
    this.action = "move";
    if (this.rng.chance(0.1)) this.store.getState().cancelMove();
    else this.store.getState().endMove();
  }

  /** A Transformer resize: beginTransform, time passes, endTransform. */
  private async resize() {
    const el = this.target((e) => e.type !== "line" && e.type !== "arrow" && e.type !== "freedraw");
    if (!el) return;
    this.begin("resize", { id: el.id });
    this.store.getState().beginTransform([el.id]);
    await sleep(this.rng.range(30, 150));
    this.gestureSteps++;
    const current = this.store.getState().elements.get(el.id);
    this.action = "resize";
    if (!current || !this.store.getState().transform) {
      this.store.getState().cancelTransform();
      return;
    }
    const factor = 0.8 + this.rng.next() * 0.5;
    this.store
      .getState()
      .endTransform([
        { ...current, width: current.width * factor, height: current.height * factor },
      ]);
  }

  /** A text edit session: open, type a few times over time, save. */
  private async editText() {
    const el = this.target((e) => canHoldText(e));
    if (!el) return;
    this.begin("text", { id: el.id });
    if (!this.store.getState().editText(el.id)) return;
    let text = "text" in el && typeof el.text === "string" ? el.text : "";
    const steps = this.rng.range(2, 4);
    for (let i = 0; i < steps; i++) {
      await sleep(this.rng.range(20, 70));
      text += String.fromCharCode(97 + this.rng.int(26));
      this.store.getState().updateTextEdit(text);
      this.gestureSteps++;
    }
    this.action = "text";
    this.store.getState().endTextEdit();
  }

  /** The wait before the next action (this client's own stream). */
  pause(): number {
    const [min, max] = this.options.pauseRange ?? [10, 60];
    return this.rng.range(min, max);
  }

  /** Ends any gesture still open (the run is settling). */
  finishGestures(): void {
    const s = this.store.getState();
    if (s.move) s.endMove();
    if (s.transform) s.cancelTransform();
    if (s.pointEdit) s.cancelPointEdit();
    if (s.textEdit) s.endTextEdit();
    if (s.erase) s.cancelErase();
    if (s.draft) s.cancelDraft();
    if (s.historyGroup) s.endHistoryGroup();
  }
}
