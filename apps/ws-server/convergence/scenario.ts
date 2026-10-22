import {
  createElement,
  serverMessageSchema,
  shouldAccept,
  type CanvasElement,
  type Role,
  type ServerMessage,
} from "@repo/common";
import { pino } from "pino";
import type { TicketVerifier } from "../src/auth/ticket.js";
import type { FlushTimings } from "../src/rooms/flush-scheduler.js";
import type { SceneLimits } from "../src/rooms/scene.js";
import { createWsServer, type WsServer } from "../src/server.js";
import { createChaosProxy, type ChaosProxy, type Direction } from "./chaos-proxy.js";
import { startChildServer, type ChildServer } from "./child-server.js";
import {
  checkLostWrites,
  checkDeleteStops,
  checkReleaseAboveHeld,
  checkRevivals,
  checkVersionDrops,
  copyKey,
  describeElement,
  detachedArrows,
  sceneDiff,
  type Failure,
  type Tombstone,
} from "./invariants.js";
import { createMemoryStore } from "./memory-store.js";
import { streamFor, type Rng } from "./prng.js";
import {
  HARNESS_ADAPTER_TIMINGS,
  SimClient,
  sleep,
  type CommitRecord,
  type SimClientOptions,
} from "./sim-client.js";
import { createTrace, type Trace } from "./trace.js";

// One seed: a real ws-server with an in-memory store, N clients (real store + WsAdapter)
// each behind a chaos proxy, a seeded edit mix and chaos schedule, then settle and check.

export interface RunOptions {
  seed: number;
  clients: number;
  /** How long clients edit. */
  durationMs: number;
  /** Turns every chaos event off (for minimising a reproduction). */
  noChaos?: boolean;
  /** Passed in so a timed-out run still has its trace. */
  trace?: Trace;
  /** A task 4.7 scenario: replaces the random chaos loop (every check still runs). */
  scenario?: Scenario;
}

export type ServerTimings = {
  joinTimeoutMs: number;
  heartbeatMs: number;
  emptyRoomTtlMs: number;
  membershipRecheckMs: number;
  flush: FlushTimings;
  updateBucket: { capacity: number; refillPerSecond: number };
};

/** One measured number against the limit fixed before the scenario was first run. */
export interface Threshold {
  name: string;
  actual: number;
  limit: number;
  unit: string;
  ok: boolean;
}

/**
 * A task 4.7 scenario (LLD 12). It runs on the same world as the random runs (real server,
 * real clients behind chaos proxies) and is followed by the same settle and the same checks;
 * `drive` replaces only the random chaos loop, `check` adds its own checks and numbers.
 */
export interface Scenario {
  name: string;
  clients: number;
  durationMs: number;
  /** Clients created but not started (the scenario starts them with ctx.startClient). */
  spareClients?: number;
  server?: Partial<ServerTimings>;
  limits?: SceneLimits;
  /** The ws-server in a child process (its own heap, killable with SIGKILL). */
  childServer?: boolean;
  role?(index: number): Role;
  client?(index: number): Partial<SimClientOptions>;
  /** POST /auth/ws-ticket failures: an error to throw for this request, or null. */
  ticketFault?(ctx: ScenarioContext, index: number): Error | "hang" | null;
  /** Error codes this scenario provokes on purpose (beyond the always-expected ones). */
  expectedErrors?: readonly string[];
  settleTimeoutMs?: number;
  drive(ctx: ScenarioContext): Promise<void>;
  check?(ctx: ScenarioContext): Promise<void>;
}

export interface ScenarioContext {
  seed: number;
  rng: Rng;
  trace: Trace;
  memory: ReturnType<typeof createMemoryStore>;
  clients: SimClient[];
  proxies: ChaosProxy[];
  userIds: string[];
  fail(failure: Failure): void;
  count(name: string): void;
  metric(name: string, value: number): void;
  /** Passes when actual <= limit. */
  threshold(name: string, actual: number, limit: number, unit: string): void;
  server(): WsServer | null;
  child(): ChildServer | null;
  restart(kind: "graceful" | "abrupt", downMs: number): Promise<void>;
  /** The server process is gone (SIGKILL); `up()` starts a new one. */
  kill(): Promise<void>;
  up(): Promise<void>;
  /** This client must stop with exactly this reason; its later commits are exempt (no access). */
  expectStop(index: number, reason: string): void;
  /** A database role change (and its notification, if `notified`). */
  setRole(index: number, role: Role, notified: boolean): void;
  /** Removed from the canvas while possibly offline (no REMOVED message reaches it). */
  removeMember(index: number): void;
  deleteCanvas(): void;
  stopActivity(): void;
  startClient(index: number): Promise<void>;
  /** Resolves with the ms waited, or -1 after the timeout. */
  waitFor(condition: () => boolean, timeoutMs: number): Promise<number>;
  /** Every active client saved, every proxy idle. */
  settledNow(): boolean;
  messages(): number;
  now(): number;
  /** The current server's port. */
  port(): number;
  /** A user the ticket check knows (ad hoc clients); its membership is ctx.memory's. */
  allowUser(userId: string): void;
  issueTicket(userId: string): string;
}

export interface RunMetrics {
  durationMs: number;
  actions: number;
  gestureSteps: number;
  commits: number;
  messages: number;
  elementUpdates: number;
  flushes: number;
  failedSaves: number;
  heldBack: number;
  heldBackTombstones: number;
  serverWinsResets: number;
  ownUndoRevivals: number;
  concurrentEditRevivals: number;
  detachedArrows: number;
  liveElements: number;
  /** Max ms from a database role change to the server applying it (re-check window). */
  roleWindowMs: number;
  /** Max ms from a removal to the member's socket closing. */
  removalCloseMs: number;
  viewerEditsInWindow: number;
  chaos: Record<string, number>;
  /** The most times one element copy went up (all connections of all clients). */
  maxSendsPerCopy: number;
  ticketRequests: number;
  scenario?: Record<string, number>;
}

export interface RunResult {
  seed: number;
  ok: boolean;
  failures: Failure[];
  metrics: RunMetrics;
  thresholds: Threshold[];
  trace: Trace;
}

export const CANVAS = "cconvergence0000000000000";
export const RECHECK_MS = 300;
const SETTLE_TIMEOUT_MS = 20_000;
const QUIET_MS = 300;
const REMOVAL_BOUND_MS = 4000;
/** FORBIDDEN is expected for this long after a downgrade (messages already in flight). */
const FORBIDDEN_GRACE_MS = 3000;

const silent = pino({ level: "silent" });

/**
 * Tickets are one-time, like the real ones (jti): "<userId>#<n>"; a reused or unknown one is
 * refused (4401). Kept by the harness, so it survives a server restart.
 */
export function createTicketBook(known: () => Set<string>) {
  const used = new Set<string>();
  let issued = 0;
  const verify = (ticket: string) => {
    const userId = ticket.split("#")[0] ?? "";
    if (!known().has(userId) || used.has(ticket) || !ticket.includes("#")) return null;
    used.add(ticket);
    return { userId };
  };
  return {
    issue: (userId: string) => `${userId}#${++issued}`,
    verify,
    verifier: {
      verify: async (ticket) => verify(ticket),
      usedCount: () => used.size,
      dispose: () => undefined,
    } satisfies TicketVerifier,
  };
}

function initialScene(rng: Rng): CanvasElement[] {
  const shapes = [0, 1, 2, 3].map((i) =>
    createElement({
      type: i % 2 === 0 ? "rectangle" : "ellipse",
      id: `init-${i}`,
      x: 100 + i * 180,
      y: 100 + rng.int(200),
      width: 120,
      height: 80,
    } as never),
  ) as CanvasElement[];
  const text = createElement({
    type: "text",
    id: "init-text",
    x: 100,
    y: 400,
    width: 60,
    height: 25,
    text: "hi",
  } as never) as CanvasElement;
  const [a, b] = shapes as [CanvasElement, CanvasElement];
  const start = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
  const end = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const arrow = createElement({
    type: "arrow",
    id: "init-arrow",
    x: start.x,
    y: start.y,
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
    points: [
      [0, 0],
      [end.x - start.x, end.y - start.y],
    ],
    startBinding: { elementId: a.id, anchor: [0.5, 0.5] },
    endBinding: { elementId: b.id, anchor: [0.5, 0.5] },
  } as never) as CanvasElement;
  return [...shapes, text, arrow];
}

type RoleEvent = { t: number; client: number; role: Role; notified: boolean; appliedAt?: number };

export async function runScenario(options: RunOptions): Promise<RunResult> {
  const { seed, scenario } = options;
  if (scenario) {
    options = { ...options, clients: scenario.clients, durationMs: scenario.durationMs };
  }
  const trace = options.trace ?? createTrace();
  const chaos = streamFor(seed, "chaos");
  const failures: Failure[] = [];
  const chaosCount: Record<string, number> = {};
  const count = (name: string) => (chaosCount[name] = (chaosCount[name] ?? 0) + 1);
  const fail = (failure: Failure) => {
    failures.push(failure);
    trace.add("failure", failure.client, failure);
  };

  // What this run does (decided up front from the chaos stream).
  const thresholds: Threshold[] = [];
  const scenarioMetrics: Record<string, number> = {};
  const plan = {
    restart: chaos.chance(0.3) ? (chaos.chance(0.5) ? "graceful" : "abrupt") : null,
    saveOutage: chaos.chance(0.25),
    deleteCanvas: chaos.chance(0.05),
    removal: options.clients > 2 && chaos.chance(0.12),
    roleChanges: chaos.chance(0.6),
  };
  trace.add("plan", undefined, plan);

  const memory = createMemoryStore(CANVAS, initialScene(chaos));
  const totalClients = options.clients + (scenario?.spareClients ?? 0);
  const userIds = Array.from({ length: totalClients }, (_, i) => `user-${i}`);
  userIds.forEach((id, i) =>
    memory.setRole(id, scenario?.role?.(i) ?? (i === 0 ? "OWNER" : "EDITOR")),
  );
  const known = new Set(userIds);
  const tickets = createTicketBook(() => known);

  /** The current server (replaced by a restart): in this process, or a child process. */
  const live = {
    server: null as WsServer | null,
    child: null as ChildServer | null,
    port: 0,
  };
  const timings: ServerTimings = {
    joinTimeoutMs: 3000,
    heartbeatMs: 1000,
    emptyRoomTtlMs: 1000,
    membershipRecheckMs: RECHECK_MS,
    flush: { debounceMs: 20, maxWaitMs: 100, retryBaseMs: 20, retryMaxMs: 100 },
    updateBucket: { capacity: 50, refillPerSecond: 30 },
    ...scenario?.server,
  };
  const startServer = async () => {
    if (scenario?.childServer) {
      live.child = await startChildServer({
        timings,
        limits: scenario.limits,
        store: memory.store,
        verify: tickets.verify,
      });
      live.port = live.child.port;
    } else {
      live.server = createWsServer({
        webOrigin: "http://localhost:3000",
        ticketVerifier: tickets.verifier,
        store: memory.store,
        logger: silent,
        timings,
        limits: scenario?.limits,
      });
      live.port = await live.server.listen(0, "127.0.0.1");
    }
    trace.add("serverStarted", undefined, { port: live.port });
  };
  await startServer();

  // ---- observation (through the proxies) ----
  let messages = 0;
  let elementUpdates = 0;
  const tombstones: Tombstone[] = [];
  const tombKeys = new Set<string>();
  const noteTomb = (element: CanvasElement, author: number | null) => {
    if (!element.isDeleted || tombKeys.has(copyKey(element))) return;
    tombKeys.add(copyKey(element));
    tombstones.push({ ...element, author });
  };
  const connections = new Map<number, number>(); // client -> current connection id
  type ConnLog = { ups: CanvasElement[]; refused: boolean };
  const connLogs = new Map<string, ConnLog>();
  const connLog = (client: number, connection: number) => {
    const key = `${client}:${connection}`;
    let log = connLogs.get(key);
    if (!log) connLogs.set(key, (log = { ups: [], refused: false }));
    return log;
  };
  const errors: { t: number; client: number; code: string }[] = [];
  /** Copies sent per connection ("client:connection"), and how often each copy went up. */
  const sentOnConnection = new Map<string, Set<string>>();
  const sendsPerCopy = new Map<string, number>();
  /** Connections with a CANVAS_FULL or FORBIDDEN: their copies wait for the next room_state. */
  const refusedConnections = new Map<number, Set<string>>();
  /** Copies refused and not taken by the server: never sent again (LLD 6.7). */
  const mustNotResend = new Map<number, Set<string>>();
  const connectionOpens = new Map<number, number[]>();
  /** "client:connection" pairs that received a room_state (joined on that connection). */
  const roomStateOn = new Set<string>();
  /** The connection of each client that was closed with 4404. */
  const closed404 = new Map<number, number>();
  /** Every copy this client delivered to the server, over all its connections. */
  const sentBy = (client: number) => {
    const copies = new Set<string>();
    for (const [key, sent] of sentOnConnection) {
      if (key.startsWith(`${client}:`)) for (const copy of sent) copies.add(copy);
    }
    return copies;
  };
  /** Scenario: a client that must stop with exactly this reason. */
  const expectedStops = new Map<number, { reason: string; t: number }>();
  const lostAccess = new Map<number, number>();
  const viewerSends: { t: number; client: number; copy: CanvasElement }[] = [];
  const roleEvents: RoleEvent[] = [];
  const removals = new Map<number, { t: number; notified: boolean }>();
  let viewerEditsInWindow = 0;
  let removalCloseMs = 0;

  const proxies: ChaosProxy[] = [];
  const clients: SimClient[] = [];

  const observe = (client: number, direction: Direction, connection: number, text: string) => {
    messages++;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }
    if (direction === "up") {
      const message = parsed as { type: string; payload: { elements?: CanvasElement[] } };
      if (message.type !== "elements_update") return;
      elementUpdates++;
      const elements = message.payload.elements ?? [];
      connLog(client, connection).ups.push(...elements);
      const key = `${client}:${connection}`;
      const onThis = sentOnConnection.get(key) ?? new Set<string>();
      sentOnConnection.set(key, onThis);
      for (const element of elements) {
        const copy = copyKey(element);
        sendsPerCopy.set(copy, (sendsPerCopy.get(copy) ?? 0) + 1);
        if (onThis.has(copy)) {
          fail({
            invariant: "6-budget",
            label: "COPY_SENT_TWICE_ON_CONNECTION",
            rule: "LLD 6.7 (pending changes are sent once; a resend only follows a new room_state)",
            client,
            detail: { copy, connection },
          });
        }
        onThis.add(copy);
        if (mustNotResend.get(client)?.has(copy)) {
          fail({
            invariant: "5-errors",
            label: "REFUSED_COPY_RESENT",
            rule: "LLD 6.7 (CANVAS_FULL / FORBIDDEN: the server copy wins, a refused change is not resent)",
            client,
            detail: { copy, connection },
          });
        }
      }
      const dbRole = memory.roleOf(userIds[client]!);
      for (const element of elements) {
        noteTomb(element, client);
        if (dbRole === "VIEWER" || dbRole === null) {
          viewerSends.push({ t: trace.now(), client, copy: element });
        }
      }
      trace.add("up", client, {
        connection,
        elements: elements.map((e) => `${e.id}@${e.version}${e.isDeleted ? "x" : ""}`),
      });
      return;
    }
    const result = serverMessageSchema.safeParse(parsed);
    if (!result.success) {
      fail({
        invariant: "5-errors",
        label: "INVALID_SERVER_MESSAGE",
        rule: "LLD 6.2 (every message validates)",
        client,
        detail: text.slice(0, 200),
      });
      return;
    }
    const message: ServerMessage = result.data;
    if (message.type === "elements_update" || message.type === "room_state") {
      for (const element of message.payload.elements) noteTomb(element, null);
    }
    if (message.type === "error") {
      errors.push({ t: trace.now(), client, code: message.payload.code });
      if (message.payload.code !== "REMOVED") connLog(client, connection).refused = true;
      if (message.payload.code === "CANVAS_FULL" || message.payload.code === "FORBIDDEN") {
        const refused = refusedConnections.get(client) ?? new Set<string>();
        for (const copy of sentOnConnection.get(`${client}:${connection}`) ?? []) refused.add(copy);
        refusedConnections.set(client, refused);
      }
    }
    if (message.type === "room_state") {
      roomStateOn.add(`${client}:${connection}`);
      // What the server did not take of a refused connection must never go up again.
      const refused = refusedConnections.get(client);
      if (refused) {
        const taken = new Set(message.payload.elements.map(copyKey));
        const never = mustNotResend.get(client) ?? new Set<string>();
        for (const copy of refused) if (!taken.has(copy)) never.add(copy);
        mustNotResend.set(client, never);
        refusedConnections.delete(client);
      }
    }
    if (message.type === "role_changed") {
      const event = [...roleEvents]
        .reverse()
        .find((e) => e.client === client && e.role === message.payload.role);
      if (event && event.appliedAt === undefined) event.appliedAt = trace.now();
    }
    if (message.type !== "cursor_update") {
      trace.add("down", client, {
        connection,
        type: message.type,
        ...(message.type === "error" ? { code: message.payload.code } : {}),
        ...(message.type === "saved" ? { ack: message.payload.ack } : {}),
        ...(message.type === "elements_update"
          ? { elements: message.payload.elements.map((e) => `${e.id}@${e.version}`) }
          : {}),
        ...(message.type === "room_state"
          ? { role: message.payload.role, elements: message.payload.elements.length }
          : {}),
      });
    }
  };

  // (b) "saved" is never false: everything sent on this connection is stored or superseded.
  let savedChecks = 0;
  const onStatus = (client: SimClient, status: string) => {
    if (status !== "saved" || !memory.exists()) return;
    const connection = connections.get(client.index);
    if (connection === undefined) return;
    const log = connLogs.get(`${client.index}:${connection}`);
    if (!log || log.refused) return;
    savedChecks++;
    const persisted = memory.persisted();
    for (const copy of log.ups) {
      const stored = persisted.get(copy.id);
      if (stored && !shouldAccept(stored, copy)) continue;
      fail({
        invariant: "b-saved-is-true",
        label: "SAVED_BEFORE_STORED",
        rule: "LLD 6.4 (the saved rule: saved only when every sent update is stored)",
        client: client.index,
        detail: { sent: describeElement(copy), id: copy.id, stored: describeElement(stored) },
      });
      return;
    }
  };

  for (let i = 0; i < totalClients; i++) {
    const proxy = createChaosProxy({
      serverPort: () => live.port,
      observer: {
        message: (direction, connection, text) => observe(i, direction, connection, text),
        opened: (connection) => {
          connections.set(i, connection);
          connectionOpens.set(i, [...(connectionOpens.get(i) ?? []), trace.now()]);
          trace.add("connOpen", i, connection);
        },
        closed: (connection, code) => {
          if (code === 4404) closed404.set(i, connection);
          trace.add("connClose", i, { connection, code });
        },
      },
    });
    proxy.setRandom(streamFor(seed, `proxy-${i}`).next);
    const port = await proxy.listen();
    proxies.push(proxy);
    clients.push(
      new SimClient({
        index: i,
        userId: userIds[i]!,
        canvasId: CANVAS,
        proxyUrl: `ws://127.0.0.1:${port}/ws`,
        rng: streamFor(seed, `client-${i}`),
        trace,
        dbRole: () => memory.roleOf(userIds[i]!),
        onStatus,
        getTicket: async () => {
          const fault = scenario?.ticketFault?.(ctx, i);
          if (fault === "hang") return new Promise<string>(() => undefined);
          if (fault) throw fault;
          return tickets.issue(userIds[i]!);
        },
        adapterTimings: HARNESS_ADAPTER_TIMINGS,
        ...scenario?.client?.(i),
      }),
    );
  }

  /** Every step is time-boxed: a hang is a harness failure, never a stuck process. */
  const teardown = async () => {
    const step = async (name: string, work: Promise<unknown>) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const hung = await Promise.race([
        work.then(() => false),
        new Promise<boolean>((done) => (timer = setTimeout(() => done(true), 3000))),
      ]);
      clearTimeout(timer);
      if (hung) {
        fail({ invariant: "teardown", label: "TEARDOWN_HUNG", rule: "harness", detail: name });
      }
    };
    for (const client of clients) client.dispose();
    await step("proxies", Promise.all(proxies.map((proxy) => proxy.close())));
    if (live.server) await step("server", live.server.close());
    if (live.child) await step("child server", live.child.kill());
  };

  // ---- the scenario's handle on this run ----
  let stopActivity = () => {};
  let canvasDeletedAt: number | null = null;
  const active = () => clients.filter((c) => !c.removed && !c.fatal && c.started);
  const settled = () =>
    active().every((c) => c.adapter.status === "saved") && proxies.every((p) => p.idle());
  const restartServer = async (kind: "graceful" | "abrupt", downMs: number) => {
    if (live.child) {
      await live.child.kill();
      live.child = null;
    } else {
      const old = live.server!;
      if (kind === "graceful") {
        old.stopAccepting();
        await old.rooms.flushAll();
        old.closeSockets(1001, "Server shutting down.");
      }
      await old.close();
      live.server = null;
    }
    await sleep(downMs);
    await startServer();
  };
  const ctx: ScenarioContext = {
    seed,
    rng: chaos,
    trace,
    memory,
    clients,
    proxies,
    userIds,
    fail,
    count,
    metric: (name, value) => {
      scenarioMetrics[name] = value;
      trace.add("metric", undefined, { name, value });
    },
    threshold: (name, actual, limit, unit) => {
      const ok = actual <= limit;
      thresholds.push({ name, actual, limit, unit, ok });
      if (!ok) {
        fail({
          invariant: "threshold",
          label: `THRESHOLD_${name}`,
          rule: `task 4.7 pass threshold (${name} <= ${limit} ${unit}, fixed before the first run)`,
          detail: { actual, limit, unit },
        });
      }
    },
    server: () => live.server,
    child: () => live.child,
    restart: restartServer,
    kill: async () => {
      count("kill");
      trace.add("chaos", undefined, "kill");
      if (live.child) await live.child.kill();
      else await live.server?.close();
      live.child = null;
      live.server = null;
    },
    up: startServer,
    // Its access ends when it stops (checked: with exactly this reason); like a removal, what
    // it committed before then may never reach the server (a 401 goes to sign-in).
    expectStop: (index, reason) => {
      expectedStops.set(index, { reason, t: trace.now() });
    },
    setRole: (index, role, notified) => {
      const user = userIds[index]!;
      memory.setRole(user, role);
      roleEvents.push({ t: trace.now(), client: index, role, notified });
      if (notified) live.server?.rooms.changeRole(CANVAS, user, role);
      trace.add("roleChange", index, { role, notified });
    },
    removeMember: (index) => {
      memory.removeMember(userIds[index]!);
      lostAccess.set(index, trace.now());
      trace.add("removal", index, { notified: false });
    },
    deleteCanvas: () => {
      canvasDeletedAt = trace.now();
      memory.deleteCanvas();
      live.server?.rooms.deleteCanvas(CANVAS);
      count("canvasDeleted");
      trace.add("chaos", undefined, "canvasDeleted");
    },
    stopActivity: () => stopActivity(),
    startClient: async (index) => {
      await clients[index]!.start();
    },
    waitFor: async (condition, timeoutMs) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (condition()) return Date.now() - start;
        await sleep(10);
      }
      return condition() ? Date.now() - start : -1;
    },
    settledNow: settled,
    messages: () => messages,
    now: () => trace.now(),
    port: () => live.port,
    allowUser: (userId) => known.add(userId),
    issueTicket: (userId) => tickets.issue(userId),
  };

  /** A stopped client never asks for a ticket or connects again (LLD 6.7: no retry loop). */
  const checkNoRetryAfterStop = () => {
    for (const client of clients) {
      if (!client.fatal) continue;
      const after = client.ticketRequests.filter((t) => t > client.fatal!.t).length;
      const opens = (connectionOpens.get(client.index) ?? []).filter(
        (t) => t > client.fatal!.t + 50,
      );
      if (after > 0 || opens.length > 0) {
        fail({
          invariant: "5-errors",
          label: "RETRY_AFTER_STOP",
          rule: "LLD 6.7 (4401 after its one retry, 4403 and 4404 stop for good)",
          client: client.index,
          detail: { fatal: client.fatal, ticketRequestsAfter: after, connectionsAfter: opens },
        });
      }
    }
  };
  /** A client the scenario expects to stop must stop with exactly that reason. */
  const checkExpectedStops = () => {
    for (const [index, expected] of expectedStops) {
      const fatal = clients[index]!.fatal;
      if (fatal?.reason === expected.reason) continue;
      fail({
        invariant: "5-errors",
        label: "EXPECTED_STOP_MISSING",
        rule: "LLD 6.7 (4403 / 4404 / 401 end with the right stop and panel)",
        client: index,
        detail: { expected: expected.reason, fatal },
      });
    }
  };

  try {
    // ---- load ----
    let loadTimer: ReturnType<typeof setTimeout> | undefined;
    const loaded = await Promise.race([
      Promise.all(clients.slice(0, options.clients).map((client) => client.start())).then(
        () => true,
      ),
      new Promise<boolean>((done) => (loadTimer = setTimeout(() => done(false), 10_000))),
    ]);
    clearTimeout(loadTimer);
    if (!loaded) {
      fail({ invariant: "setup", label: "CLIENTS_DID_NOT_LOAD", rule: "LLD 6.1", detail: null });
      return finish();
    }

    // ---- activity + chaos ----
    const deadline = Date.now() + options.durationMs;
    let stopped = false;
    stopActivity = () => (stopped = true);
    const activity = clients.map(async (client) => {
      while (!stopped && Date.now() < deadline && !client.removed && !client.fatal) {
        if (client.idle || !client.started) {
          await sleep(25);
          continue;
        }
        await client.act();
        await sleep(client.pause());
      }
    });

    let restarted = false;
    let outageDone = false;
    let outageTimer: ReturnType<typeof setTimeout> | undefined;
    let removalDone = false;
    const chaosLoop = (async () => {
      if (scenario) {
        await scenario.drive(ctx);
        return;
      }
      while (!stopped && Date.now() < deadline) {
        await sleep(chaos.range(40, 140));
        if (options.noChaos) continue;
        const elapsed = options.durationMs - (deadline - Date.now());
        const roll = chaos.int(100);
        const victim = chaos.int(options.clients);
        if (roll < 15) {
          const ms = chaos.pick([0, 0, 20, 60, 120]);
          proxies[victim]!.setDelay(ms);
          count("delay");
          trace.add("chaos", victim, { delay: ms });
        } else if (roll < 22) {
          proxies[victim]!.drop();
          count("drop");
          trace.add("chaos", victim, "drop");
        } else if (roll < 27) {
          const ms = chaos.range(300, 2500);
          proxies[victim]!.pause(ms);
          count("pause");
          trace.add("chaos", victim, { pause: ms });
        } else if (roll < 37 && plan.roleChanges && victim !== 0) {
          const user = userIds[victim]!;
          const current = memory.roleOf(user);
          if (current === null) continue;
          const role: Role = current === "VIEWER" ? "EDITOR" : "VIEWER";
          const notified = chaos.chance(0.7);
          memory.setRole(user, role); // The HTTP server's commit...
          const event: RoleEvent = { t: trace.now(), client: victim, role, notified };
          roleEvents.push(event);
          if (notified) live.server?.rooms.changeRole(CANVAS, user, role); // ...then the notifier.
          count(notified ? "roleChange" : "roleChangeLost");
          trace.add("roleChange", victim, { role, notified });
        } else if (roll < 42 && plan.saveOutage && !outageDone) {
          outageDone = true;
          const ms = chaos.range(300, 1000);
          memory.setFailing(true);
          count("saveOutage");
          trace.add("chaos", undefined, { saveOutage: ms });
          outageTimer = setTimeout(() => {
            memory.setFailing(false);
            trace.add("chaos", undefined, "saveOutageOver");
          }, ms);
        } else if (roll < 47 && plan.restart && !restarted && elapsed > options.durationMs / 3) {
          restarted = true;
          count(`restart-${plan.restart}`);
          trace.add("chaos", undefined, { restart: plan.restart });
          const old = live.server!;
          if (plan.restart === "graceful") {
            old.stopAccepting();
            await old.rooms.flushAll();
            old.closeSockets(1001, "Server shutting down.");
          }
          await old.close();
          live.server = null;
          await sleep(chaos.range(50, 300));
          await startServer();
        } else if (roll < 50 && plan.removal && !removalDone && victim !== 0) {
          removalDone = true;
          const user = userIds[victim]!;
          const notified = chaos.chance(0.7);
          memory.removeMember(user);
          clients[victim]!.removed = true;
          removals.set(victim, { t: trace.now(), notified });
          if (notified) live.server?.rooms.removeUser(CANVAS, user);
          count(notified ? "removal" : "removalLost");
          trace.add("removal", victim, { notified });
        } else if (roll < 52 && plan.deleteCanvas && elapsed > options.durationMs / 2) {
          canvasDeletedAt = trace.now();
          memory.deleteCanvas();
          live.server?.rooms.deleteCanvas(CANVAS);
          count("canvasDeleted");
          trace.add("chaos", undefined, "canvasDeleted");
          stopped = true;
        }
      }
    })();

    await chaosLoop;
    stopped = true;
    await Promise.all(activity);
    for (const client of clients) client.finishGestures();

    // ---- heal ----
    for (const proxy of proxies) {
      proxy.setDelay(0);
      proxy.resume();
      proxy.setNetwork("up");
    }
    clearTimeout(outageTimer);
    memory.setFailing(false);
    trace.add("settling");

    if (canvasDeletedAt !== null) {
      // The 4404 path: every client stops with not_found, nothing is saved again.
      const until = Date.now() + 3000;
      while (Date.now() < until && active().length > 0) await sleep(25);
      checkExpectedStops();
      checkNoRetryAfterStop();
      // "not_found" if a room_state arrived on the connection the 4404 closed (joined),
      // "unavailable" only if that 4404 answered a rejoin (task 4.7, G5).
      const stops = clients
        .filter((client) => client.started && !client.removed)
        .map((client) => {
          const connection = closed404.get(client.index);
          return {
            client: client.index,
            reason: client.fatal?.reason ?? null,
            joined:
              connection === undefined ? null : roomStateOn.has(`${client.index}:${connection}`),
          };
        });
      for (const failure of checkDeleteStops(stops)) fail(failure);
      return finish();
    }

    // ---- settle ----
    let quietSince = 0;
    let lastMessages = -1;
    const settleUntil = Date.now() + (scenario?.settleTimeoutMs ?? SETTLE_TIMEOUT_MS);
    while (Date.now() < settleUntil) {
      if (settled() && messages === lastMessages) {
        if (quietSince && Date.now() - quietSince >= QUIET_MS) break;
        if (!quietSince) quietSince = Date.now();
      } else quietSince = 0;
      lastMessages = messages;
      await sleep(25);
    }
    if (!(settled() && quietSince)) {
      fail({
        invariant: "settle",
        label: "DID_NOT_SETTLE",
        rule: "LLD 6.4 / 6.7 (every client reaches saved after reconnecting)",
        detail: clients.map((c) => ({
          client: c.index,
          status: c.adapter.status,
          removed: c.removed,
          fatal: c.fatal,
          role: c.role,
        })),
      });
      return finish();
    }
    // Removed clients must have been closed within a bound.
    for (const [index, removal] of removals) {
      const fatal = clients[index]!.fatal;
      const took = fatal ? fatal.t - removal.t : Infinity;
      removalCloseMs = Math.max(removalCloseMs, Number.isFinite(took) ? took : 0);
      if (fatal?.reason !== "forbidden" || took > REMOVAL_BOUND_MS) {
        fail({
          invariant: "c-roles-enforced",
          label: "REMOVED_USER_NOT_CLOSED",
          rule: "CLAUDE.md rule 20 / LLD 6.8 (removal closes with 4403; re-check every 5 min)",
          client: index,
          detail: { fatal, tookMs: took, notified: removal.notified },
        });
      }
    }

    // ---- 1. identical scenes ----
    const settledClients = active();
    const first = settledClients[0]!;
    const reference = first.store.getState().elements;
    for (const client of settledClients.slice(1)) {
      const diff = sceneDiff(reference, client.store.getState().elements);
      if (diff.length === 0) continue;
      fail({
        invariant: "1-identical-scenes",
        label: "CLIENTS_DIVERGED",
        rule: "LLD 3.2 (same result in any arrival order) / 6.7 (re-sync after reconnect)",
        client: client.index,
        detail: diff.slice(0, 5).map((id) => ({
          id,
          [`client${first.index}`]: describeElement(reference.get(id)),
          [`client${client.index}`]: describeElement(client.store.getState().elements.get(id)),
        })),
      });
    }

    // ---- 2. persisted == clients ----
    const persisted = memory.persisted();
    const persistedDiff = sceneDiff(reference, persisted);
    if (persistedDiff.length > 0) {
      fail({
        invariant: "2-persisted-equals-clients",
        label: "PERSISTED_DIFFERS",
        rule: "LLD 6.5 (the room's flush writes the live scene)",
        detail: persistedDiff.slice(0, 5).map((id) => ({
          id,
          client: describeElement(reference.get(id)),
          persisted: describeElement(persisted.get(id)),
        })),
      });
    }

    // ---- 3. no revivals ----
    const commitsByCopy = new Map<string, { client: number; record: CommitRecord }>();
    for (const client of clients) {
      for (const record of client.commits) {
        commitsByCopy.set(copyKey(record), { client: client.index, record });
        if (record.isDeleted) {
          noteTomb(
            {
              id: record.id,
              version: record.version,
              versionNonce: record.versionNonce,
              isDeleted: true,
            } as CanvasElement,
            client.index,
          );
        }
      }
    }
    // A tombstone first seen in a broadcast gets its author from the commit log.
    for (const tomb of tombstones) {
      if (tomb.author === null) tomb.author = commitsByCopy.get(copyKey(tomb))?.client ?? null;
    }
    const revivals = checkRevivals(reference, tombstones, commitsByCopy);
    for (const failure of revivals.failures.slice(0, 5)) fail(failure);

    // ---- 4. versions never go down (and rule 18's release rule) ----
    for (const client of clients) {
      for (const failure of checkReleaseAboveHeld(client.index, client.commits)) fail(failure);
      for (const failure of checkVersionDrops(client.index, client.versionDrops)) fail(failure);
    }

    // ---- 5. only documented errors ----
    for (const error of errors) {
      const downgrade = [...roleEvents]
        .reverse()
        .find((e) => e.client === error.client && e.role === "VIEWER" && e.t <= error.t);
      const expected =
        error.code === "RATE_LIMITED" ||
        (scenario?.expectedErrors ?? []).includes(error.code) ||
        (error.code === "FORBIDDEN" &&
          (memory.roleOf(userIds[error.client]!) === "VIEWER" ||
            (downgrade !== undefined && error.t - downgrade.t <= FORBIDDEN_GRACE_MS))) ||
        (error.code === "REMOVED" && removals.has(error.client));
      if (!expected) {
        fail({
          invariant: "5-errors",
          label: `UNEXPECTED_${error.code}`,
          rule: "LLD 6.4 (documented error codes only)",
          client: error.client,
          detail: error,
        });
      }
    }
    checkExpectedStops();
    checkNoRetryAfterStop();
    for (const client of clients) {
      if (client.fatal && !client.removed && !expectedStops.has(client.index)) {
        fail({
          invariant: "5-errors",
          label: `UNEXPECTED_STOP_${client.fatal.reason}`,
          rule: "LLD 6.7 (only 4403 / 4404 stop a client)",
          client: client.index,
          detail: client.fatal,
        });
      }
    }

    // ---- a. no lost writes ----
    for (const failure of checkLostWrites(
      reference,
      clients.map((c) => ({
        index: c.index,
        commits: c.commits,
        resets: c.resets,
        lostAccessAt: removals.get(c.index)?.t ?? lostAccess.get(c.index) ?? null,
        // Stopped for good (a 401): only what it never managed to send is exempt.
        ...(expectedStops.has(c.index) ? { sentBeforeStop: sentBy(c.index) } : {}),
      })),
    ).slice(0, 5)) {
      fail(failure);
    }

    // ---- c. viewer-authored copies never persisted (except within the re-check window) ----
    const everPersisted = new Set<string>();
    for (const snapshot of memory.state.snapshots) {
      for (const element of snapshot.elements.values()) everPersisted.add(copyKey(element));
    }
    for (const send of viewerSends) {
      if (!everPersisted.has(copyKey(send.copy))) continue;
      // The last loss of edit rights before the send: a downgrade or a removal.
      const removal = removals.get(send.client);
      const changes = [
        ...roleEvents.filter((e) => e.client === send.client),
        ...(removal ? [{ ...removal, client: send.client, role: null }] : []),
      ].filter((e) => e.t <= send.t);
      const change = changes.sort((a, b) => a.t - b.t).at(-1);
      const inWindow =
        change !== undefined &&
        change.role !== "EDITOR" &&
        !change.notified &&
        send.t - change.t <= RECHECK_MS + 400;
      if (inWindow) {
        viewerEditsInWindow++;
        continue;
      }
      fail({
        invariant: "c-roles-enforced",
        label: "VIEWER_EDIT_PERSISTED",
        rule: "CLAUDE.md rule 17 / LLD 6.6 (a VIEWER's elements_update is refused)",
        client: send.client,
        detail: { copy: describeElement(send.copy), id: send.copy.id, roleChange: change },
      });
      break;
    }

    // ---- d. what was saved is never lost: persisted versions never go down ----
    // Covers restarts: everything in the last flush before a kill survives (LLD 6.5).
    const highest = new Map<string, CanvasElement>();
    for (const snapshot of memory.state.snapshots) {
      for (const [id, element] of snapshot.elements) {
        const before = highest.get(id);
        if (before && shouldAccept(element, before)) {
          fail({
            invariant: "d-saved-survives",
            label: "PERSISTED_VERSION_WENT_DOWN",
            rule: "LLD 6.5 (a flush writes the live scene; nothing saved is lost on restart)",
            detail: { id, before: describeElement(before), after: describeElement(element) },
          });
          break;
        }
        if (!before || shouldAccept(before, element)) highest.set(id, element);
      }
    }

    if (scenario?.check) await scenario.check(ctx);

    // ---- 6. budget ----
    const metrics = collect();
    const budget = 400 * options.clients + 60 * (metrics.actions + metrics.gestureSteps);
    if (metrics.messages > budget || metrics.flushes > metrics.durationMs / 10 + 100) {
      fail({
        invariant: "6-budget",
        label: "OVER_BUDGET",
        rule: "LLD 6.5 / 6.7 (debounced flush, 50 ms send batching)",
        detail: { messages: metrics.messages, budget, flushes: metrics.flushes },
      });
    }
    return finish(revivals.stats, reference);
  } finally {
    await teardown();
  }

  function collect(
    stats = { ownUndo: 0, concurrentEdit: 0 },
    scene?: ReadonlyMap<string, CanvasElement>,
  ): RunMetrics {
    const sum = (fn: (c: SimClient) => number) => clients.reduce((n, c) => n + fn(c), 0);
    const windows = roleEvents
      .filter((e) => e.appliedAt !== undefined)
      .map((e) => e.appliedAt! - e.t);
    return {
      durationMs: trace.now(),
      actions: sum((c) => c.actions),
      gestureSteps: sum((c) => c.gestureSteps),
      commits: sum((c) => c.commits.length),
      messages,
      elementUpdates,
      flushes: memory.state.snapshots.length,
      failedSaves: memory.state.failedSaves,
      heldBack: sum((c) => c.heldBack),
      heldBackTombstones: sum((c) => c.heldBackTombstones),
      serverWinsResets: sum((c) => c.resets.length),
      ownUndoRevivals: stats.ownUndo,
      concurrentEditRevivals: stats.concurrentEdit,
      detachedArrows: scene ? detachedArrows(scene) : 0,
      liveElements: scene ? [...scene.values()].filter((e) => !e.isDeleted).length : 0,
      roleWindowMs: windows.length ? Math.max(...windows) : 0,
      removalCloseMs,
      viewerEditsInWindow,
      chaos: { ...chaosCount, savedChecks },
      maxSendsPerCopy: Math.max(0, ...sendsPerCopy.values()),
      ticketRequests: sum((c) => c.ticketRequests.length),
      ...(scenario ? { scenario: scenarioMetrics } : {}),
    };
  }

  function finish(
    stats?: { ownUndo: number; concurrentEdit: number },
    scene?: ReadonlyMap<string, CanvasElement>,
  ): RunResult {
    return {
      seed,
      ok: failures.length === 0,
      failures,
      metrics: collect(stats, scene),
      thresholds,
      trace,
    };
  }
}
