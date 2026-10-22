import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer, type RawData } from "ws";

// A WebSocket proxy between ONE simulated client and the current ws-server: it delays
// messages (keeping their order, like TCP), drops the connection, or pauses the client (both
// directions held). It survives a server restart: each connection dials the server's
// current port. Every message is reported to `observe` with the connection id.
// Network modes for NEW connections (task 4.7): "refuse" (the client sees 1006 at once, as
// with no network) and "blackhole" (the handshake never answers, as after a sleep or on a
// captive network). freeze() holds the CURRENT connections forever (a sleeping machine: the
// socket looks open but nothing moves); new connections are not affected.

export type Direction = "up" | "down";

export interface ProxyObserver {
  /** A message delivered to the other side (up: client -> server). */
  message(direction: Direction, connection: number, text: string): void;
  opened(connection: number): void;
  closed(connection: number, code: number): void;
}

/** Valid codes for ws close(); anything else becomes a terminate (the peer sees 1006). */
const closable = (code: number) =>
  code === 1000 ||
  code === 1001 ||
  code === 1011 ||
  code === 1013 ||
  (code >= 3000 && code <= 4999);

type Pipe = {
  id: number;
  client: WebSocket;
  server: WebSocket | null;
  /** Client messages before the upstream is open. */
  early: string[];
  /**
   * One queue and ONE timer per direction, so delivery order is exactly arrival order (two
   * timers due in the same millisecond run in no guaranteed order). A close rides the down
   * queue behind the messages before it.
   */
  queues: Record<Direction, { at: number; payload: string | { close: number } }[]>;
  timers: Record<Direction, ReturnType<typeof setTimeout> | undefined>;
  /** Held while paused, in order. */
  held: { direction: Direction; text: string }[];
  /** The server closed while paused: passed on after the held messages. */
  pendingClose: number | null;
  /** Held forever (freeze): only a kill ends it. */
  frozen: boolean;
  dead: boolean;
};

export type NetworkMode = "up" | "refuse" | "blackhole";

export function createChaosProxy(options: { serverPort(): number; observer: ProxyObserver }) {
  const http = createServer((_req, res) => res.writeHead(404).end());
  const wss = new WebSocketServer({ noServer: true });
  let network: NetworkMode = "up";
  /** Black-holed handshakes, destroyed when the network comes back or on close. */
  const stalled = new Set<Duplex>();
  http.on("upgrade", (req, socket, head) => {
    socket.on("error", () => undefined);
    if (network === "refuse") {
      socket.destroy();
      return;
    }
    if (network === "blackhole") {
      stalled.add(socket);
      socket.on("close", () => stalled.delete(socket));
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });
  const pipes = new Set<Pipe>();
  /** Server sides of frozen connections whose client went away (see kill). */
  const dangling = new Set<WebSocket>();
  let nextId = 0;
  let delayMax = 0;
  let pausedUntil = 0;
  let pauseTimer: ReturnType<typeof setTimeout> | undefined;
  let random = Math.random;

  const text = (data: RawData) =>
    Array.isArray(data) ? Buffer.concat(data).toString() : Buffer.from(data as Buffer).toString();

  function deliver(pipe: Pipe, direction: Direction, payload: string) {
    if (pipe.dead) return;
    const target = direction === "up" ? pipe.server : pipe.client;
    if (!target || target.readyState !== WebSocket.OPEN) return;
    target.send(payload);
    options.observer.message(direction, pipe.id, payload);
  }

  /** Delivers every due head of the queue, in order, then waits for the next one. */
  function pump(pipe: Pipe, direction: Direction) {
    pipe.timers[direction] = undefined;
    const queue = pipe.queues[direction];
    while (!pipe.dead && queue.length > 0 && queue[0]!.at <= Date.now()) {
      const { payload } = queue.shift()!;
      if (typeof payload === "string") deliver(pipe, direction, payload);
      else kill(pipe, payload.close);
    }
    if (!pipe.dead && queue.length > 0) {
      pipe.timers[direction] = setTimeout(
        () => pump(pipe, direction),
        Math.max(0, queue[0]!.at - Date.now()),
      );
    }
  }

  function enqueue(pipe: Pipe, direction: Direction, payload: string | { close: number }) {
    const queue = pipe.queues[direction];
    const delay = delayMax > 0 && typeof payload === "string" ? Math.floor(random() * delayMax) : 0;
    // Never before the message ahead of it.
    const at = Math.max(Date.now() + delay, queue.at(-1)?.at ?? 0);
    queue.push({ at, payload });
    if (pipe.timers[direction] === undefined) pump(pipe, direction);
  }

  function schedule(pipe: Pipe, direction: Direction, payload: string) {
    if (pipe.frozen) return; // A sleeping machine: lost, the connection is dead anyway.
    if (Date.now() < pausedUntil) {
      pipe.held.push({ direction, text: payload });
      return;
    }
    enqueue(pipe, direction, payload);
  }

  function closeAfterQueued(pipe: Pipe, code: number) {
    enqueue(pipe, "down", { close: code });
  }

  function kill(pipe: Pipe, code: number) {
    if (pipe.dead) return;
    pipe.dead = true;
    clearTimeout(pipe.timers.up);
    clearTimeout(pipe.timers.down);
    pipe.queues.up.length = 0;
    pipe.queues.down.length = 0;
    pipes.delete(pipe);
    for (const socket of [pipe.client, pipe.server]) {
      if (!socket) continue;
      if (pipe.frozen && socket === pipe.server) {
        // A frozen machine's close never reaches the server: its side stays open (half-open
        // TCP) until the server goes away or the proxy closes.
        dangling.add(socket);
        socket.on("close", () => dangling.delete(socket));
        socket.on("error", () => undefined);
        continue;
      }
      // Our handlers ignore a dead pipe; ws's own listeners must stay (they untrack clients).
      socket.on("error", () => undefined);
      if (socket.readyState === WebSocket.OPEN && closable(code)) socket.close(code);
      else socket.terminate();
    }
    options.observer.closed(pipe.id, code);
  }

  wss.on("connection", (client, req) => {
    const pipe: Pipe = {
      id: ++nextId,
      client,
      server: null,
      early: [],
      queues: { up: [], down: [] },
      timers: { up: undefined, down: undefined },
      held: [],
      pendingClose: null,
      frozen: false,
      dead: false,
    };
    pipes.add(pipe);
    options.observer.opened(pipe.id);
    const query = (req.url ?? "").split("?")[1] ?? "";
    const upstream = new WebSocket(`ws://127.0.0.1:${options.serverPort()}/ws?${query}`);
    pipe.server = upstream;
    client.on("message", (data) => {
      const payload = text(data);
      if (upstream.readyState !== WebSocket.OPEN) pipe.early.push(payload);
      else schedule(pipe, "up", payload);
    });
    upstream.on("open", () => {
      for (const payload of pipe.early.splice(0)) schedule(pipe, "up", payload);
    });
    upstream.on("message", (data) => schedule(pipe, "down", text(data)));
    // Close codes pass through once everything queued before them was delivered.
    upstream.on("close", (code) => {
      if (pipe.frozen) return; // The client never hears of it (no network).
      if (Date.now() < pausedUntil) pipe.pendingClose = code;
      else closeAfterQueued(pipe, code);
    });
    client.on("close", (code) => kill(pipe, code));
    upstream.on("error", () => kill(pipe, 1006));
    client.on("error", () => kill(pipe, 1006));
  });

  return {
    async listen(): Promise<number> {
      await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
      return (http.address() as AddressInfo).port;
    },
    setRandom(fn: () => number) {
      random = fn;
    },
    /** Each message waits a random 0..ms (order kept). 0: no delay. */
    setDelay(ms: number) {
      delayMax = ms;
    },
    /** Drops every connection abruptly (the client sees 1006). */
    drop() {
      for (const pipe of [...pipes]) kill(pipe, 1006);
    },
    /** Holds both directions for `ms` (a frozen tab or a stalled network). */
    pause(ms: number) {
      pausedUntil = Math.max(pausedUntil, Date.now() + ms);
      clearTimeout(pauseTimer);
      pauseTimer = setTimeout(() => this.resume(), pausedUntil - Date.now());
    },
    resume() {
      pausedUntil = 0;
      clearTimeout(pauseTimer);
      pauseTimer = undefined;
      for (const pipe of [...pipes]) {
        for (const { direction, text: payload } of pipe.held.splice(0)) {
          schedule(pipe, direction, payload);
        }
        if (pipe.pendingClose !== null) closeAfterQueued(pipe, pipe.pendingClose);
      }
    },
    isPaused: () => Date.now() < pausedUntil,
    /** How NEW connections behave (see the top). "up" also drops stalled handshakes. */
    setNetwork(mode: NetworkMode) {
      network = mode;
      if (mode !== "blackhole") for (const socket of [...stalled]) socket.destroy();
    },
    network: () => network,
    /** The current connections hang forever: open on both ends, nothing delivered. */
    freeze() {
      for (const pipe of pipes) {
        pipe.frozen = true;
        pipe.held.length = 0;
        pipe.queues.up.length = 0;
        pipe.queues.down.length = 0;
      }
    },
    /** Connections currently open (frozen ones included). */
    openCount: () => pipes.size,
    /** No message waiting anywhere. */
    idle: () =>
      [...pipes].every(
        (pipe) =>
          pipe.frozen ||
          (pipe.queues.up.length === 0 && pipe.queues.down.length === 0 && pipe.held.length === 0),
      ),
    async close() {
      this.resume();
      this.setNetwork("up");
      for (const pipe of [...pipes]) kill(pipe, 1001);
      for (const socket of dangling) socket.terminate();
      for (const socket of wss.clients) socket.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}

export type ChaosProxy = ReturnType<typeof createChaosProxy>;
