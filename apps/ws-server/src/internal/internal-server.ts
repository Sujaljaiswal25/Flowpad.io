import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { isIP } from "node:net";
import type { AddressInfo } from "node:net";
import {
  INTERNAL_MAX_BODY_BYTES,
  INTERNAL_PATHS,
  INTERNAL_SECRET_HEADER,
  internalCanvasDeletedSchema,
  internalMembersChangedSchema,
} from "@repo/common";
import type { Logger } from "pino";
import { errorForLog } from "../logger.js";
import type { RoomManager } from "../rooms/room-manager.js";
import { secretsEqual } from "./secret.js";

// The internal listener (LLD 6.8, CLAUDE.md rule 20): the HTTP server tells this process
// about role changes, removed members and deleted canvases. Loopback only by default; the
// shared secret is the second layer. Plain node:http: no CORS headers, no WebSocket
// upgrades, bodies never logged (ids only).

/** Requests handled at once; more get 503 (only the HTTP server should ever call). */
export const INTERNAL_MAX_CONCURRENT = 8;

type InternalRooms = Pick<RoomManager, "changeRole" | "removeUser" | "deleteCanvas">;

type InternalServerOptions = {
  /** INTERNAL_SECRET (at least 32 characters, checked by config.ts). */
  secret: string;
  rooms: InternalRooms;
  logger: Logger;
  maxConcurrent?: number;
};

/** True for 127.0.0.0/8, ::1 and localhost. */
export function isLoopbackHost(host: string): boolean {
  if (host === "localhost" || host === "::1") return true;
  return isIP(host) === 4 && host.startsWith("127.");
}

class HttpFailure extends Error {
  constructor(readonly status: 400 | 401 | 404 | 413 | 415 | 503) {
    super(String(status));
  }
}

/** Generic bodies: they never echo anything from the request. */
const BODIES: Record<HttpFailure["status"], string> = {
  400: "Bad request",
  401: "Unauthorized",
  404: "Not found",
  413: "Payload too large",
  415: "Unsupported media type",
  503: "Busy",
};

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > INTERNAL_MAX_BODY_BYTES) {
      reject(new HttpFailure(413));
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > INTERNAL_MAX_BODY_BYTES) {
        reject(new HttpFailure(413));
        req.pause();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpFailure(400);
  }
}

export function createInternalServer({
  secret,
  rooms,
  logger,
  maxConcurrent = INTERNAL_MAX_CONCURRENT,
}: InternalServerOptions) {
  const log = logger.child({ listener: "internal" });
  let inFlight = 0;

  async function handle(req: IncomingMessage): Promise<void> {
    const presented = req.headers[INTERNAL_SECRET_HEADER];
    if (typeof presented !== "string" || !secretsEqual(secret, presented)) {
      throw new HttpFailure(401);
    }
    const path = new URL(req.url ?? "/", "http://internal").pathname;
    const known = path === INTERNAL_PATHS.membersChanged || path === INTERNAL_PATHS.canvasDeleted;
    if (req.method !== "POST" || !known) throw new HttpFailure(404);
    const type = req.headers["content-type"] ?? "";
    if (type.split(";")[0]?.trim().toLowerCase() !== "application/json") {
      throw new HttpFailure(415);
    }
    const body = parseJson(await readBody(req));

    if (path === INTERNAL_PATHS.canvasDeleted) {
      const parsed = internalCanvasDeletedSchema.safeParse(body);
      if (!parsed.success) throw new HttpFailure(400);
      const connections = rooms.deleteCanvas(parsed.data.canvasId);
      log.info({ path, canvasId: parsed.data.canvasId, connections }, "Internal: canvas deleted");
      return;
    }
    const parsed = internalMembersChangedSchema.safeParse(body);
    if (!parsed.success) throw new HttpFailure(400);
    const { canvasId, userId } = parsed.data;
    // The rooms never change an OWNER's connections (role or removal).
    const connections =
      "role" in parsed.data
        ? rooms.changeRole(canvasId, userId, parsed.data.role)
        : rooms.removeUser(canvasId, userId);
    log.info({ path, canvasId, userId, connections }, "Internal: members changed");
  }

  const reply = (res: ServerResponse, status: number) => {
    if (res.headersSent) return;
    if (status === 204) {
      res.writeHead(204).end();
      return;
    }
    const text = JSON.stringify({ error: BODIES[status as HttpFailure["status"]] ?? "Error" });
    res.writeHead(status, { "content-type": "application/json", connection: "close" }).end(text);
  };

  const http = createServer((req, res) => {
    if (inFlight >= maxConcurrent) {
      reply(res, 503);
      req.resume();
      return;
    }
    inFlight++;
    res.on("close", () => inFlight--);
    handle(req).then(
      () => reply(res, 204),
      (error: unknown) => {
        if (error instanceof HttpFailure) {
          // The path only: never the body, the headers or the secret.
          if (error.status === 401) log.warn({ path: req.url?.split("?")[0] }, "Internal: refused");
          reply(res, error.status);
          return;
        }
        log.error({ err: errorForLog(error) }, "Internal request failed");
        reply(res, 500);
      },
    );
  });
  // No WebSocket on this port: an upgrade request is dropped.
  http.on("upgrade", (_req, socket) => socket.destroy());
  http.on("clientError", (_error, socket) => socket.destroy());
  http.headersTimeout = 5000;
  http.requestTimeout = 5000;

  return {
    /** Resolves with the bound port. Warns when the host is not loopback. */
    listen(port: number, host: string): Promise<number> {
      if (!isLoopbackHost(host)) {
        log.warn(
          { host },
          "The internal listener is not bound to loopback: keep its port off the public network",
        );
      }
      return new Promise((resolve, reject) => {
        http.once("error", reject);
        http.listen(port, host, () => resolve((http.address() as AddressInfo).port));
      });
    },
    close(): Promise<void> {
      http.closeAllConnections();
      return new Promise((resolve) => {
        if (!http.listening) resolve();
        else http.close(() => resolve());
      });
    },
  };
}

export type InternalServer = ReturnType<typeof createInternalServer>;
