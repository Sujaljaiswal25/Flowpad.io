import v8 from "node:v8";
import vm from "node:vm";
import { ApiError } from "../../web/shared/api/api";
import { MAX_OFFLINE_PENDING } from "../../web/features/collaboration/sync/ws-adapter";
import { DEFAULT_FLUSH_TIMINGS } from "../src/rooms/flush-scheduler.js";
import { createChaosProxy } from "./chaos-proxy.js";
import { type Scenario, type ScenarioContext } from "./scenario.js";
import { HARNESS_ADAPTER_TIMINGS, SimClient, sleep } from "./sim-client.js";
import { streamFor } from "./prng.js";
import { CANVAS } from "./scenario.js";

// Task 4.7 (reconnect hardening, PRD COL-7) scenarios for the convergence harness.
// `pnpm test:convergence --scenario <name>|fast|all`. Each one runs on the same world and is
// followed by the same settle and checks as the random runs; it only replaces the random
// chaos loop and adds checks of its own.
//
// PASS THRESHOLDS: fixed before the first run (task 4.7) and never tuned to the results.
// Each comes with the arithmetic it was derived from.
export const THRESHOLDS = {
  // long-offline (harness backoff: at most 420 ms between attempts; join timeout 4 s).
  /** online event to "saved": one ticket, one join, the merge resend, a 20 ms flush. */
  longOfflineOnlineToSavedMs: 1500,
  /** About 3.5 s refused (<= 420 ms apart: ~9) + 3 s black-holed (2 s ticket timeout: ~2). */
  longOfflineTicketRequests: 40,
  /** The offline queue's cap (LLD 6.7). */
  longOfflinePending: MAX_OFFLINE_PENDING,

  // restart (production flush: 2 s debounce).
  /** Server back to every client joined again: harness backoff <= 420 ms, plus the join. */
  restartRejoinMs: 1500,
  /** A graceful (SIGTERM) restart flushes first: nothing may be lost. */
  restartLostOnGraceful: 0,
  /** Review 4.7: an editor leaving flushes at once, so a kill after a tab close loses nothing. */
  restartLostOnTabClose: 0,

  // revoked-offline / deleted-offline.
  /** Back online to the 4404 stop: one ticket, one refused join. */
  revokedOnlineToStopMs: 1500,

  // storm (50 clients, PRODUCTION backoff 1, 2, 4 s +-20%, production adapter timeouts and
  // flush). Faults for 6 s after the drop: 8% network errors, 4% 429 with Retry-After 2 s.
  /**
   * Drop to every client saved: the worst likely path is two faults (1.2 + 2.4 s), the third
   * attempt at <= 8.4 s (after the fault window), the join, then the 2 s flush debounce.
   */
  stormDropSettleMs: 12_000,
  /** Server back (after 3 s down) to every client saved: attempt 3 at <= 8.4 s, + 2 s flush. */
  stormRestartSettleMs: 12_000,
  /** A herd is all 50 in the same 100 ms; +-20% jitter spreads the first wave over 400 ms. */
  stormPeakTicketsPer100ms: 25,
  /** Server heap during the storm over the idle baseline with 50 joined clients. */
  stormHeapPeakGrowthMb: 50,
  /** After the storm and a full GC: per-connection state of dead sockets is gone. */
  stormHeapAfterGrowthMb: 5,
  /** New process after the restart storm (GC) against the old one's baseline. */
  stormRestartHeapVsBaselineMb: 10,
  /** Up + down per client per storm: ~49 user_left + ~49 user_joined + room_state + saved. */
  stormMessagesPerClient: 150,

  // rejected (scene cap 12 live, update bucket 3 + 4/s).
  /** A refused copy goes up once, is resent at most once per new connection that needs it. */
  rejectedMaxSendsPerCopy: 4,

  // join-leave.
  /** Harness heap after a full GC, from cycle 20 to the end (trace off): ~5 KB per cycle. */
  joinLeaveHeapGrowthKbPerCycle: 5,

  // sleep-wake (harness: stale after 1.5 s hidden; production 1 s forced-reconnect gap).
  /** Wake (visible + online) to "saved" on a NEW connection. */
  sleepWakeToSavedMs: 1500,
  /** Connections opened by the client whose network flaps 10 times in 1.5 s. */
  flapConnections: 12,
  /** Its open connections at any moment (the dying one and the new one). */
  flapMaxOpenConnections: 2,
  /** The last online of the flaps to "saved". */
  flapOnlineToSavedMs: 1500,
} as const;

const MB = 1024 * 1024;

v8.setFlagsFromString("--expose_gc");
const gc = vm.runInNewContext("gc") as () => void;

const networkError = () => new ApiError("NETWORK_ERROR", 0, "Can't reach the server.");

/** A client's network is gone: new connections refused, the current one dropped, `offline`. */
function goOffline(ctx: ScenarioContext, index: number) {
  ctx.proxies[index]!.setNetwork("refuse");
  ctx.proxies[index]!.drop();
  ctx.clients[index]!.goOffline();
}

function goOnline(ctx: ScenarioContext, index: number) {
  ctx.proxies[index]!.setNetwork("up");
  ctx.clients[index]!.goOnline();
}

/** Ticket requests of one client while its network is down fail like fetch would. */
const offlineTickets: Scenario["ticketFault"] = (ctx, index) => {
  const network = ctx.proxies[index]!.network();
  if (network === "refuse") return networkError();
  if (network === "blackhole") return "hang";
  return null;
};

/** Ms until the first new connection of `index` after `since` is saved; -1 on timeout. */
async function savedOnNewConnection(
  ctx: ScenarioContext,
  index: number,
  since: number,
  timeoutMs: number,
) {
  const client = ctx.clients[index]!;
  const start = ctx.now();
  const waited = await ctx.waitFor(
    () =>
      client.statuses.some((s) => s.t > since && s.status !== "saved") &&
      client.adapter.status === "saved",
    timeoutMs,
  );
  return waited < 0 ? -1 : ctx.now() - start + (start - since);
}

// ---------------------------------------------------------------------------------------

const longOffline: Scenario = {
  name: "long-offline",
  clients: 3,
  durationMs: 8000,
  ticketFault: offlineTickets,
  async drive(ctx) {
    const pending: number[] = [];
    const sampler = setInterval(() => pending.push(ctx.clients[1]!.pendingCount()), 50);
    await sleep(500);
    const offlineAt = ctx.now();
    goOffline(ctx, 1); // Keeps editing.
    await sleep(3500);
    ctx.proxies[1]!.setNetwork("blackhole"); // Stalled: handshakes and tickets hang.
    await sleep(3000);
    const ticketsOffline = ctx.clients[1]!.ticketRequests.filter((t) => t > offlineAt).length;
    const onlineAt = ctx.now();
    goOnline(ctx, 1);
    const toSaved = await savedOnNewConnection(ctx, 1, onlineAt, 5000);
    clearInterval(sampler);
    ctx.stopActivity();
    ctx.metric("offlineMs", onlineAt - offlineAt);
    ctx.metric("offlineCommits", ctx.clients[1]!.commits.filter((c) => c.t > offlineAt).length);
    ctx.threshold(
      "longOfflineTicketRequests",
      ticketsOffline,
      THRESHOLDS.longOfflineTicketRequests,
      "requests",
    );
    ctx.threshold(
      "longOfflinePending",
      Math.max(0, ...pending),
      THRESHOLDS.longOfflinePending,
      "ids",
    );
    ctx.threshold(
      "longOfflineOnlineToSavedMs",
      toSaved < 0 ? Infinity : toSaved,
      THRESHOLDS.longOfflineOnlineToSavedMs,
      "ms",
    );
  },
};

// ---------------------------------------------------------------------------------------

const restart: Scenario = {
  name: "restart",
  clients: 3,
  spareClients: 2,
  durationMs: 6000,
  role: (i) => (i === 0 ? "OWNER" : i === 4 ? "VIEWER" : "EDITOR"),
  server: { flush: DEFAULT_FLUSH_TIMINGS },
  settleTimeoutMs: 30_000,
  async drive(ctx) {
    const rejoined = async (since: number) => {
      const start = ctx.now();
      const ok = await ctx.waitFor(
        () =>
          ctx.clients
            .slice(0, 3)
            .every((c) =>
              c.statuses.some(
                (s) => s.t > since && (s.status === "saving" || s.status === "saved"),
              ),
            ),
        10_000,
      );
      return ok < 0 ? Infinity : ctx.now() - start;
    };
    await sleep(1500);
    await ctx.waitFor(ctx.settledNow, 8000);
    // Accepted but not flushed yet (2 s debounce): an abrupt kill, no SIGTERM.
    await sleep(600);
    const snapshotsBefore = ctx.memory.state.snapshots.length;
    await ctx.restart("abrupt", 200);
    const abruptRejoin = await rejoined(ctx.now());
    ctx.metric("abruptRejoinMs", abruptRejoin);
    ctx.metric("snapshotsBeforeAbrupt", snapshotsBefore);
    await sleep(1500);
    await ctx.restart("graceful", 200);
    const graceful = await rejoined(ctx.now());
    ctx.metric("gracefulRejoinMs", graceful);
    ctx.threshold(
      "restartRejoinMs",
      Math.max(abruptRejoin, graceful),
      THRESHOLDS.restartRejoinMs,
      "ms",
    );
    await sleep(1000);
    ctx.stopActivity();
  },
  // After every core check: what CAN be lost (LLD 6.5 known limit), measured, not assumed.
  async check(ctx) {
    for (const client of ctx.clients.slice(0, 3)) client.dispose();
    const [editor, viewer] = [ctx.clients[3]!, ctx.clients[4]!];
    /**
     * "tab-closed": the editor closes its tab (the server sees the leave and flushes at once).
     * "network-died": its network dies, then the tab is closed (the server never sees it).
     */
    const measure = async (kind: "abrupt" | "graceful", how: "tab-closed" | "network-died") => {
      await sleep(300); // The room flushed when the last client left.
      await ctx.startClient(4);
      await ctx.startClient(3);
      await ctx.waitFor(() => editor.adapter.status === "saved", 3000);
      const before = editor.commits.length;
      for (let i = 0; i < 3; i++) await editor.act();
      await ctx.waitFor(() => editor.adapter.status !== "saving", 1000);
      await sleep(150); // Accepted and broadcast (the viewer has them), not flushed (2 s).
      const mine = editor.commits.slice(before);
      if (how === "network-died") ctx.proxies[3]!.freeze();
      editor.dispose(); // The viewer stays: the room is not empty.
      await sleep(50);
      await ctx.restart(kind, 100);
      await ctx.waitFor(() => viewer.adapter.status === "saved", 5000);
      await sleep(2500); // Anything that would be resent is flushed by now.
      const persisted = ctx.memory.persisted();
      const lost = mine.filter((c) => (persisted.get(c.id)?.version ?? -1) < c.version);
      viewer.dispose();
      return { committed: mine.length, lost: new Set(lost.map((c) => c.id)).size };
    };
    const tabClosed = await measure("abrupt", "tab-closed");
    ctx.metric("tabClosedCommits", tabClosed.committed);
    ctx.threshold(
      "restartLostOnTabClose",
      tabClosed.lost,
      THRESHOLDS.restartLostOnTabClose,
      "elements",
    );
    const networkDied = await measure("abrupt", "network-died");
    ctx.metric("limitCommitsNetworkDied", networkDied.committed);
    ctx.metric("limitLostOnKillNetworkDied", networkDied.lost);
    const graceful = await measure("graceful", "network-died");
    ctx.metric("controlCommitsGraceful", graceful.committed);
    ctx.threshold(
      "restartLostOnGraceful",
      graceful.lost,
      THRESHOLDS.restartLostOnGraceful,
      "elements",
    );
  },
};

// ---------------------------------------------------------------------------------------

const revokedOffline: Scenario = {
  name: "revoked-offline",
  clients: 5,
  durationMs: 3500,
  ticketFault: offlineTickets,
  async drive(ctx) {
    await sleep(300);
    for (const i of [1, 2, 3]) goOffline(ctx, i); // They keep editing offline.
    await sleep(700);
    ctx.removeMember(1); // Owner removed them: no REMOVED reaches an offline client.
    ctx.expectStop(1, "unavailable");
    ctx.setRole(2, "VIEWER", true); // Downgraded (nobody to notify: not in the room).
    // 3: its share link was revoked. By design (LLD 4) members who joined keep access, so
    // nothing changes for it: it must rejoin and merge like any other client.
    await sleep(700);
    const onlineAt = ctx.now();
    for (const i of [1, 2, 3]) goOnline(ctx, i);
    const stop = await ctx.waitFor(() => ctx.clients[1]!.fatal !== null, 5000);
    ctx.threshold(
      "revokedOnlineToStopMs",
      stop < 0 ? Infinity : ctx.clients[1]!.fatal!.t - onlineAt,
      THRESHOLDS.revokedOnlineToStopMs,
      "ms",
    );
    await sleep(1500);
    ctx.stopActivity();
  },
  async check(ctx) {
    const [removed, viewer, linkRevoked] = [ctx.clients[1]!, ctx.clients[2]!, ctx.clients[3]!];
    if (viewer.role !== "VIEWER" || viewer.fatal) {
      ctx.fail({
        invariant: "c-roles-enforced",
        label: "OFFLINE_DOWNGRADE_NOT_APPLIED",
        rule: "LLD 6.7 (a role found changed in room_state makes the store read-only)",
        client: 2,
        detail: { role: viewer.role, fatal: viewer.fatal },
      });
    }
    if (linkRevoked.fatal || linkRevoked.role !== "EDITOR") {
      ctx.fail({
        invariant: "5-errors",
        label: "LINK_REVOKE_CUT_MEMBER",
        rule: "LLD 4 (revoking a link stops new joins; members who joined keep access)",
        client: 3,
        detail: { role: linkRevoked.role, fatal: linkRevoked.fatal },
      });
    }
    ctx.metric(
      "removedTicketRequestsAfterStop",
      removed.ticketRequests.filter((t) => t > (removed.fatal?.t ?? Infinity)).length,
    );
  },
};

const deletedOffline: Scenario = {
  name: "deleted-offline",
  clients: 3,
  durationMs: 2500,
  ticketFault: offlineTickets,
  async drive(ctx) {
    await sleep(300);
    goOffline(ctx, 2);
    await sleep(500);
    ctx.expectStop(2, "unavailable");
    ctx.deleteCanvas(); // 0 and 1 are in the room: 4404 while joined, "deleted by the owner".
    await sleep(500);
    goOnline(ctx, 2); // Its rejoin is refused: deleted or removed cannot be told apart.
    ctx.stopActivity();
  },
};

// ---------------------------------------------------------------------------------------

/** Sliding 100 ms window maximum over sorted times. */
function peakPer100ms(times: number[]): number {
  const sorted = [...times].sort((a, b) => a - b);
  let peak = 0;
  for (let i = 0, j = 0; i < sorted.length; i++) {
    while (sorted[i]! - sorted[j]! >= 100) j++;
    peak = Math.max(peak, i - j + 1);
  }
  return peak;
}

const STORM_CLIENTS = 50;
const SESSION_EXPIRED = new Set([7, 31]);

const storm: Scenario = {
  name: "storm",
  clients: STORM_CLIENTS,
  durationMs: 120_000,
  childServer: true,
  server: { flush: DEFAULT_FLUSH_TIMINGS, heartbeatMs: 30_000, joinTimeoutMs: 10_000 },
  // Production backoff (1, 2, 4 ... 15 s +-20%) and production adapter timeouts.
  client: () => ({ realBackoff: true, adapterTimings: undefined, pauseRange: [300, 900] }),
  settleTimeoutMs: 30_000,
  ticketFault(ctx, index) {
    const window = (ctx as StormContext).faultWindow;
    if (!window || ctx.now() > window.until) return null;
    if (SESSION_EXPIRED.has(index)) return new ApiError("UNAUTHENTICATED", 401, "Please sign in.");
    const roll = window.rng.next();
    if (roll < 0.08) return networkError();
    if (roll < 0.12) {
      return Object.assign(new ApiError("RATE_LIMITED", 429, "Too many requests."), {
        retryAfterMs: 2000,
      });
    }
    return null;
  },
  async drive(ctx) {
    const storm = ctx as StormContext;
    const child = () => ctx.child()!;
    const allSaved = () => ctx.settledNow();
    const idle = (value: boolean) => ctx.clients.forEach((c) => (c.idle = value));

    // Edit a little, then measure the idle baseline with 50 joined clients.
    await sleep(3000);
    idle(true);
    await ctx.waitFor(allSaved, 15_000);
    await sleep(500);
    const baseline = (await child().stats(true)).memory.heapUsed;
    ctx.metric("serverHeapBaselineMb", baseline / MB);
    ctx.metric("serverRssBaselineMb", (await child().stats()).memory.rss / MB);

    const sample = (into: number[]) => {
      const timer = setInterval(() => {
        void ctx
          .child()
          ?.stats()
          .then(
            (s) => into.push(s.memory.heapUsed),
            () => undefined,
          );
      }, 100);
      return () => clearInterval(timer);
    };
    const ticketsSince = (t: number) =>
      ctx.clients.flatMap((c) => c.ticketRequests.filter((x) => x >= t));
    const messagesAt = () => ctx.messages();

    // ---- A: everybody's network blips at once; the server stays up; tickets fail ----
    idle(false);
    await sleep(1000);
    const heapA: number[] = [];
    const stopA = sample(heapA);
    const dropAt = ctx.now();
    const messagesBeforeA = messagesAt();
    storm.faultWindow = { until: dropAt + 6000, rng: streamFor(ctx.seed, "storm-faults") };
    for (const i of SESSION_EXPIRED) ctx.expectStop(i, "unauthenticated");
    idle(true);
    for (const proxy of ctx.proxies) proxy.drop();
    const settleA = await ctx.waitFor(() => ctx.now() - dropAt > 200 && allSaved(), 30_000);
    stopA();
    const ticketsA = ticketsSince(dropAt);
    const messagesA = messagesAt() - messagesBeforeA;
    const afterA = (await child().stats(true)).memory.heapUsed;
    ctx.metric("dropSettleMs", settleA);
    ctx.metric("dropTicketRequests", ticketsA.length);
    ctx.metric("dropMessages", messagesA);
    ctx.metric("serverHeapPeakDropMb", Math.max(...heapA) / MB);
    ctx.metric("serverHeapAfterDropMb", afterA / MB);
    ctx.threshold(
      "stormDropSettleMs",
      settleA < 0 ? Infinity : settleA,
      THRESHOLDS.stormDropSettleMs,
      "ms",
    );
    ctx.threshold(
      "stormPeakTicketsPer100ms(drop)",
      peakPer100ms(ticketsA),
      THRESHOLDS.stormPeakTicketsPer100ms,
      "requests",
    );
    ctx.threshold(
      "stormHeapPeakGrowthMb",
      (Math.max(...heapA) - baseline) / MB,
      THRESHOLDS.stormHeapPeakGrowthMb,
      "MB",
    );
    ctx.threshold(
      "stormHeapAfterGrowthMb",
      (afterA - baseline) / MB,
      THRESHOLDS.stormHeapAfterGrowthMb,
      "MB",
    );
    ctx.threshold(
      "stormMessagesPerClient(drop)",
      messagesA / STORM_CLIENTS,
      THRESHOLDS.stormMessagesPerClient,
      "messages",
    );

    // ---- B: the server process is killed (no SIGTERM) and comes back after 3 s ----
    idle(false);
    await sleep(1500);
    idle(true);
    const messagesBeforeB = messagesAt();
    const killAt = ctx.now();
    await ctx.kill();
    await sleep(3000);
    const heapB: number[] = [];
    await ctx.up();
    const upAt = ctx.now();
    const stopB = sample(heapB);
    const settleB = await ctx.waitFor(allSaved, 30_000);
    stopB();
    const ticketsB = ticketsSince(killAt);
    const messagesB = messagesAt() - messagesBeforeB;
    const afterB = await child().stats(true);
    ctx.metric("restartSettleMs", settleB);
    ctx.metric("restartTicketRequests", ticketsB.length);
    ctx.metric("restartMessages", messagesB);
    ctx.metric("serverHeapPeakRestartMb", Math.max(0, ...heapB) / MB);
    ctx.metric("serverHeapAfterRestartMb", afterB.memory.heapUsed / MB);
    ctx.metric("serverRssAfterRestartMb", afterB.memory.rss / MB);
    ctx.metric("serverSocketsAfter", afterB.server?.sockets ?? -1);
    ctx.metric("upAtMs", upAt - killAt);
    ctx.threshold(
      "stormRestartSettleMs",
      settleB < 0 ? Infinity : settleB,
      THRESHOLDS.stormRestartSettleMs,
      "ms",
    );
    ctx.threshold(
      "stormPeakTicketsPer100ms(restart)",
      peakPer100ms(ticketsB),
      THRESHOLDS.stormPeakTicketsPer100ms,
      "requests",
    );
    ctx.threshold(
      "stormRestartHeapVsBaselineMb",
      (afterB.memory.heapUsed - baseline) / MB,
      THRESHOLDS.stormRestartHeapVsBaselineMb,
      "MB",
    );
    ctx.threshold(
      "stormMessagesPerClient(restart)",
      messagesB / STORM_CLIENTS,
      THRESHOLDS.stormMessagesPerClient,
      "messages",
    );
    ctx.stopActivity();
  },
};
type StormContext = ScenarioContext & {
  faultWindow?: { until: number; rng: ReturnType<typeof streamFor> };
};

// ---------------------------------------------------------------------------------------

const rejected: Scenario = {
  name: "rejected",
  clients: 4,
  durationMs: 3000,
  limits: { maxLive: 12, maxStored: 120, maxBytes: 20 * MB },
  server: { updateBucket: { capacity: 3, refillPerSecond: 4 }, membershipRecheckMs: 60_000 },
  expectedErrors: ["CANVAS_FULL"],
  async drive(ctx) {
    // In-flight messages, so a downgrade meets edits already on their way (FORBIDDEN).
    for (const proxy of ctx.proxies) proxy.setDelay(60);
    await sleep(1000);
    ctx.setRole(2, "VIEWER", true);
    await sleep(1000);
    ctx.setRole(2, "EDITOR", true);
    await sleep(1000);
    ctx.stopActivity();
  },
  async check(ctx) {
    const codes = ctx.trace.events
      .filter((e) => e.kind === "down" && (e.data as { type?: string }).type === "error")
      .map((e) => (e.data as { code: string }).code);
    const n = (code: string) => codes.filter((c) => c === code).length;
    ctx.metric("canvasFull", n("CANVAS_FULL"));
    ctx.metric("rateLimited", n("RATE_LIMITED"));
    ctx.metric("forbidden", n("FORBIDDEN"));
    for (const code of ["CANVAS_FULL", "RATE_LIMITED"]) {
      if (n(code) > 0) continue;
      ctx.fail({
        invariant: "scenario",
        label: `NOT_EXERCISED_${code}`,
        rule: "harness (the scenario must provoke what it tests)",
        detail: null,
      });
    }
  },
};

// ---------------------------------------------------------------------------------------

function joinLeave(cycles: number): Scenario {
  return {
    name: cycles > 100 ? "join-leave-long" : "join-leave",
    clients: 1,
    durationMs: 600_000,
    server: { emptyRoomTtlMs: 300 },
    async drive(ctx) {
      const server = ctx.server()!;
      const resources = () => {
        const counts: Record<string, number> = {};
        for (const name of process.getActiveResourcesInfo()) counts[name] = (counts[name] ?? 0) + 1;
        return counts;
      };
      const proxy = createChaosProxy({
        serverPort: () => ctx.port(),
        observer: { message: () => undefined, opened: () => undefined, closed: () => undefined },
      });
      const port = await proxy.listen();
      const owner = ctx.clients[0]!;
      owner.idle = true;
      await ctx.waitFor(() => owner.adapter.status === "saved", 3000);
      owner.disconnect(); // The room empties during the cycles.
      const empty = () => {
        const s = server.stats();
        return s.rooms + s.loading + s.dropTimers + s.clients + s.flushTimers + s.sockets === 0;
      };
      await ctx.waitFor(empty, 3000);
      const listenersBefore = server.stats().listeners;
      const resourcesBefore = resources();
      let heapAt20 = 0;
      for (let cycle = 0; cycle < cycles; cycle++) {
        if (cycle === 20) {
          ctx.trace.setEnabled(false);
          ctx.memory.setRecordSnapshots(false);
          gc();
          heapAt20 = process.memoryUsage().heapUsed;
        }
        const userId = `cycle-${cycle}`;
        ctx.allowUser(userId);
        ctx.memory.setRole(userId, "EDITOR");
        const client = new SimClient({
          index: 100 + cycle,
          userId,
          canvasId: CANVAS,
          proxyUrl: `ws://127.0.0.1:${port}/ws`,
          rng: streamFor(ctx.seed, userId),
          trace: ctx.trace,
          dbRole: () => "EDITOR",
          onStatus: () => undefined,
          getTicket: async () => ctx.issueTicket(userId),
          adapterTimings: HARNESS_ADAPTER_TIMINGS,
        });
        await client.start();
        for (let i = 0; i < 2; i++) await client.act();
        client.finishGestures();
        const saved = await ctx.waitFor(() => client.adapter.status === "saved", 3000);
        client.dispose();
        ctx.memory.removeMember(userId);
        if (saved < 0) {
          ctx.fail({
            invariant: "settle",
            label: "CYCLE_DID_NOT_SAVE",
            rule: "LLD 6.4",
            detail: { cycle },
          });
          break;
        }
        // Every 10 cycles the room must empty completely (drop after the TTL, timers gone).
        if (cycle % 10 === 9 && (await ctx.waitFor(empty, 3000)) < 0) {
          ctx.fail({
            invariant: "leak",
            label: "ROOM_NOT_RELEASED",
            rule: "LLD 6.5 (last client leaves: flush, drop after the TTL; no timer left)",
            detail: { cycle, stats: server.stats() },
          });
          break;
        }
      }
      await ctx.waitFor(empty, 3000);
      await proxy.close();
      await sleep(200);
      gc();
      const heapEnd = process.memoryUsage().heapUsed;
      ctx.trace.setEnabled(true);
      ctx.memory.setRecordSnapshots(true);
      const after = server.stats();
      const resourcesAfter = resources();
      const grew = Object.entries(resourcesAfter).filter(([k, n]) => n > (resourcesBefore[k] ?? 0));
      ctx.metric("cycles", cycles);
      ctx.metric("serverListenersBefore", listenersBefore);
      ctx.metric("serverListenersAfter", after.listeners);
      ctx.metric("heapGrowthMb", (heapEnd - heapAt20) / MB);
      if (after.listeners !== listenersBefore || grew.length > 0 || !empty()) {
        ctx.fail({
          invariant: "leak",
          label: "LEAK_AFTER_JOIN_LEAVE",
          rule: "LLD 6.5 (rooms drop, timers cleared, no listener or socket left)",
          detail: { stats: after, listenersBefore, grew },
        });
      }
      ctx.threshold(
        "joinLeaveHeapGrowthKbPerCycle",
        (heapEnd - heapAt20) / 1024 / Math.max(1, cycles - 20),
        THRESHOLDS.joinLeaveHeapGrowthKbPerCycle,
        "KB",
      );
      owner.reconnect(); // Back for the core checks.
      owner.idle = false;
      await sleep(300);
      ctx.stopActivity();
    },
  };
}

// ---------------------------------------------------------------------------------------

const sleepWake: Scenario = {
  name: "sleep-wake",
  clients: 3,
  durationMs: 6000,
  ticketFault: offlineTickets,
  async drive(ctx) {
    const [sleeper, flapper] = [ctx.clients[1]!, ctx.clients[2]!];
    await sleep(800);
    // 1 sleeps: the tab is hidden, the machine freezes (the socket looks open, nothing
    // moves) and the network is gone.
    sleeper.setVisible(false);
    sleeper.idle = true;
    ctx.proxies[1]!.freeze();
    ctx.proxies[1]!.setNetwork("blackhole");

    // 2's network flaps 10 times while it edits.
    await sleep(200);
    const flapStart = ctx.now();
    let maxOpen = 0;
    const watch = setInterval(() => (maxOpen = Math.max(maxOpen, ctx.proxies[2]!.openCount())), 5);
    const opensBefore = ctx.trace.events.filter(
      (e) => e.kind === "connOpen" && e.client === 2,
    ).length;
    let lastOnline = 0;
    for (let i = 0; i < 10; i++) {
      goOffline(ctx, 2);
      await sleep(75);
      lastOnline = ctx.now();
      goOnline(ctx, 2);
      await sleep(75);
    }
    const flapSaved = await savedOnNewConnection(ctx, 2, lastOnline, 5000);
    clearInterval(watch);
    const opens =
      ctx.trace.events.filter((e) => e.kind === "connOpen" && e.client === 2).length - opensBefore;
    ctx.metric("flapWindowMs", ctx.now() - flapStart);
    ctx.threshold("flapConnections", opens, THRESHOLDS.flapConnections, "connections");
    ctx.threshold(
      "flapMaxOpenConnections",
      maxOpen,
      THRESHOLDS.flapMaxOpenConnections,
      "connections",
    );
    ctx.threshold(
      "flapOnlineToSavedMs",
      flapSaved < 0 ? Infinity : flapSaved,
      THRESHOLDS.flapOnlineToSavedMs,
      "ms",
    );

    // 1 wakes after ~2.5 s asleep (over the 1.5 s stale limit): network back, visible, online.
    await sleep(Math.max(0, 2500 - (ctx.now() - flapStart)));
    const wakeAt = ctx.now();
    ctx.proxies[1]!.setNetwork("up");
    sleeper.setVisible(true);
    sleeper.goOnline();
    sleeper.idle = false;
    const woke = await savedOnNewConnection(ctx, 1, wakeAt, 5000);
    ctx.metric("asleepMs", wakeAt - flapStart + 200);
    ctx.threshold(
      "sleepWakeToSavedMs",
      woke < 0 ? Infinity : woke,
      THRESHOLDS.sleepWakeToSavedMs,
      "ms",
    );
    void flapper;
    await sleep(800);
    ctx.stopActivity();
  },
};

export const SCENARIOS: Record<string, Scenario> = {
  "long-offline": longOffline,
  restart,
  "revoked-offline": revokedOffline,
  "deleted-offline": deletedOffline,
  storm,
  rejected,
  "join-leave": joinLeave(60),
  "join-leave-long": joinLeave(600),
  "sleep-wake": sleepWake,
};

/** For CI (task 4.7): fast, under a minute together. */
export const FAST_SCENARIOS = ["rejected", "join-leave", "sleep-wake"];
