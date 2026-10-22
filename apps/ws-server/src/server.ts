import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { WS_CLOSE, WS_MAX_PAYLOAD_BYTES } from "@repo/common";
import type { Logger } from "pino";
import { WebSocketServer, type WebSocket } from "ws";
import type { TicketVerifier } from "./auth/ticket.js";
import { systemClock, type Clock } from "./clock.js";
import {
  DEFAULT_CONNECTION_TIMINGS,
  handleConnection,
  type ConnectionTimings,
} from "./connection.js";
import { errorForLog } from "./logger.js";
import type { FlushTimings } from "./rooms/flush-scheduler.js";
import { createRoomManager } from "./rooms/room-manager.js";
import type { SceneLimits } from "./rooms/scene.js";
import type { RoomStore } from "./store/types.js";

export const WS_PATH = "/ws";
export const HEARTBEAT_INTERVAL_MS = 30_000;

export type WsServerOptions = {
  /** WEB_ORIGIN; normalized here with `new URL(...).origin`. */
  webOrigin: string;
  ticketVerifier: TicketVerifier;
  store: RoomStore;
  logger: Logger;
  clock?: Clock;
  /** Shorter timings for tests. */
  timings?: Partial<
    ConnectionTimings & {
      heartbeatMs: number;
      emptyRoomTtlMs: number;
      membershipRecheckMs: number;
      flush: FlushTimings;
    }
  >;
  limits?: SceneLimits;
};

/** `new URL(origin).origin`, or null when it is not a URL ("null" included). */
function normalizeOrigin(origin: string): string | null {
  try {
    return new URL(origin).origin;
  } catch {
    return null;
  }
}

/** Answers an upgrade with a plain HTTP error, before any WebSocket exists. */
function rejectUpgrade(socket: Duplex, status: 403 | 404) {
  const text = status === 403 ? "Forbidden" : "Not Found";
  socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/**
 * The public WebSocket server (LLD 6.1). HTTP server + `ws` in noServer mode: upgrades only
 * on /ws, a present Origin must equal WEB_ORIGIN (else HTTP 403 before the upgrade; a
 * missing one is allowed for non-browser tools), and the ticket is checked before the
 * upgrade. A bad ticket is still upgraded and closed with 4401, so the browser sees the code.
 * Never logs the request URL: the ticket is in its query.
 */
export function createWsServer({
  webOrigin,
  ticketVerifier,
  store,
  logger,
  clock = systemClock,
  timings = {},
  limits,
}: WsServerOptions) {
  const allowedOrigin = new URL(webOrigin).origin;
  const connectionTimings: ConnectionTimings = { ...DEFAULT_CONNECTION_TIMINGS, ...timings };
  const rooms = createRoomManager({
    store,
    clock,
    logger,
    limits,
    flushTimings: timings.flush,
    emptyRoomTtlMs: timings.emptyRoomTtlMs,
  });
  // Catches lost internal notifications (LLD 6.8): the database is the truth.
  const stopRecheck = rooms.startMembershipRecheck(timings.membershipRecheckMs);
  const wss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD_BYTES });
  const alive = new WeakMap<WebSocket, boolean>();

  const http = createServer((_req, res) => {
    res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
  });

  async function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    socket.on("error", (error) => logger.warn({ err: errorForLog(error) }, "Upgrade socket error"));
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== WS_PATH) {
      rejectUpgrade(socket, 404);
      return;
    }
    const origin = req.headers.origin;
    if (origin !== undefined && normalizeOrigin(origin) !== allowedOrigin) {
      logger.warn({ path: url.pathname }, "Rejected upgrade from another origin");
      rejectUpgrade(socket, 403);
      return;
    }
    const claims = await ticketVerifier.verify(url.searchParams.get("ticket") ?? "");
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (!claims) {
        logger.info({ path: url.pathname }, "Rejected a bad or used ticket");
        ws.close(WS_CLOSE.UNAUTHORIZED, "Invalid or expired ticket.");
        return;
      }
      alive.set(ws, true);
      ws.on("pong", () => alive.set(ws, true));
      handleConnection({
        socket: ws,
        userId: claims.userId,
        rooms,
        store,
        clock,
        logger,
        timings: connectionTimings,
      });
    });
  }

  http.on("upgrade", (req, socket, head) => {
    onUpgrade(req, socket, head).catch((error: unknown) => {
      logger.error({ err: errorForLog(error) }, "Upgrade failed");
      socket.destroy();
    });
  });
  http.on("clientError", (error, socket) => {
    logger.warn({ err: errorForLog(error) }, "HTTP client error");
    socket.destroy();
  });
  wss.on("error", (error) => logger.error({ err: errorForLog(error) }, "WebSocket server error"));

  // Heartbeat (LLD 6.1): a socket that missed the last ping is terminated.
  const heartbeat = clock.setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, timings.heartbeatMs ?? HEARTBEAT_INTERVAL_MS);

  return {
    rooms,
    /** Resolves with the bound port (0 picks a free one). */
    listen(port: number, host?: string): Promise<number> {
      return new Promise((resolve, reject) => {
        http.once("error", reject);
        http.listen(port, host, () => resolve((http.address() as AddressInfo).port));
      });
    },
    /** Stops taking new connections; open sockets stay. */
    stopAccepting() {
      http.close();
    },
    closeSockets(code: number, reason: string) {
      for (const ws of wss.clients) ws.close(code, reason);
    },
    /** Leak checks: rooms, timers and sockets held, and listeners on the long-lived emitters. */
    stats() {
      const listeners = (emitter: NodeJS.EventEmitter) =>
        emitter.eventNames().reduce((n, name) => n + emitter.listenerCount(name), 0);
      return {
        ...rooms.stats(),
        sockets: wss.clients.size,
        listeners: listeners(http) + listeners(wss),
      };
    },
    /** Tests: everything down, nothing saved. */
    async close() {
      clock.clearInterval(heartbeat);
      stopRecheck();
      for (const ws of wss.clients) ws.terminate();
      rooms.dispose();
      await new Promise<void>((resolve) => {
        if (!http.listening) resolve();
        else http.close(() => resolve());
      });
    },
  };
}

export type WsServer = ReturnType<typeof createWsServer>;
