import { request as httpRequest } from "node:http";
import { Writable } from "node:stream";
import {
  INTERNAL_MAX_BODY_BYTES,
  INTERNAL_PATHS,
  INTERNAL_SECRET_HEADER,
  WS_CLOSE,
} from "@repo/common";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { systemClock } from "../../../src/clock.js";
import { createLogger } from "../../../src/logger.js";
import { createRoomManager, type RoomManager } from "../../../src/rooms/room-manager.js";
import { rect } from "../../fixtures/elements.js";
import { createFakeClient, createFakeStore, type FakeClient } from "../../fixtures/fakes.js";
import {
  createInternalServer,
  isLoopbackHost,
  type InternalServer,
} from "../../../src/internal/internal-server.js";
import { secretsEqual } from "../../../src/internal/secret.js";

const SECRET = "internal-secret-internal-secret-0123456789";
const CANVAS = "cmb1x2y3z0000abcd1234efgh";
const EDDIE = "ceddieaaaaaaaaaaaaaaaaaaa";
const OLIVE = "coliveaaaaaaaaaaaaaaaaaaa";

let rooms: RoomManager;
let server: InternalServer;
let port: number;
let logLines: string[];
let eddie: FakeClient;
let olive: FakeClient;

beforeEach(async () => {
  logLines = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logLines.push(chunk.toString());
      callback();
    },
  });
  const logger = createLogger({ level: "debug", destination });
  const store = createFakeStore();
  store.canvases.set(CANVAS, [rect("a")]);
  rooms = createRoomManager({ store, clock: systemClock, logger });
  eddie = createFakeClient(EDDIE, "EDITOR");
  olive = createFakeClient(OLIVE, "OWNER");
  await rooms.join(eddie, CANVAS);
  await rooms.join(olive, CANVAS);
  server = createInternalServer({ secret: SECRET, rooms, logger, maxConcurrent: 2 });
  port = await server.listen(0, "127.0.0.1");
});

afterEach(async () => {
  await server.close();
  rooms.dispose();
});

type Options = { path?: string; method?: string; secret?: string | null; type?: string };

function post(body: unknown, options: Options = {}) {
  const headers: Record<string, string> = { "content-type": options.type ?? "application/json" };
  const secret = options.secret === undefined ? SECRET : options.secret;
  if (secret !== null) headers[INTERNAL_SECRET_HEADER] = secret;
  return fetch(`http://127.0.0.1:${port}${options.path ?? INTERNAL_PATHS.membersChanged}`, {
    method: options.method ?? "POST",
    headers,
    body:
      options.method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("secretsEqual (constant time)", () => {
  it("is true only for the same string, whatever the lengths", () => {
    expect(secretsEqual(SECRET, SECRET)).toBe(true);
    expect(secretsEqual(SECRET, `${SECRET}x`)).toBe(false);
    expect(secretsEqual(SECRET, SECRET.slice(0, -1))).toBe(false);
    expect(secretsEqual(SECRET, "")).toBe(false);
    expect(secretsEqual("", "")).toBe(false); // An empty configured secret never matches.
  });
});

describe("isLoopbackHost", () => {
  it.each([
    ["127.0.0.1", true],
    ["127.1.2.3", true],
    ["::1", true],
    ["localhost", true],
    ["0.0.0.0", false],
    ["::", false],
    ["10.0.0.5", false],
  ])("%s -> %s", (host, loopback) => {
    expect(isLoopbackHost(host)).toBe(loopback);
  });
});

describe("internal listener: refusals", () => {
  it("401 without the secret or with a wrong one, with a generic body", async () => {
    for (const secret of [null, "wrong", `${SECRET}x`]) {
      const res = await post({ canvasId: CANVAS, userId: EDDIE, removed: true }, { secret });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
    expect(eddie.closed).toBeUndefined();
  });

  it("404 for another path or method, 415 for a non-JSON body", async () => {
    expect((await post({}, { path: "/internal/other" })).status).toBe(404);
    const get = await post(null, { method: "GET" });
    expect(get.status).toBe(404);
    expect(await get.json()).toEqual({ error: "Not found" });
    expect((await post("canvasId=x", { type: "text/plain" })).status).toBe(415);
  });

  it("413 for a body over 4 KB", async () => {
    const res = await post({ canvasId: CANVAS, pad: "x".repeat(INTERNAL_MAX_BODY_BYTES) });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "Payload too large" });
  });

  it("400 for bad JSON or a body that fails the schema (role OWNER included)", async () => {
    for (const body of [
      "{oops",
      { canvasId: CANVAS, userId: EDDIE },
      { canvasId: CANVAS, userId: EDDIE, role: "OWNER" },
      { canvasId: CANVAS, userId: EDDIE, role: "VIEWER", removed: true },
    ]) {
      const res = await post(body);
      expect(res.status).toBe(400);
    }
    expect(eddie.role).toBe("EDITOR");
  });

  it("503 above the concurrency limit (slow bodies hold their slot)", async () => {
    const held = [0, 1].map(() => {
      const req = httpRequest({
        host: "127.0.0.1",
        port,
        method: "POST",
        path: INTERNAL_PATHS.membersChanged,
        headers: { "content-type": "application/json", [INTERNAL_SECRET_HEADER]: SECRET },
      });
      req.on("error", () => undefined);
      req.write("{"); // Never finished.
      return req;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const res = await post({ canvasId: CANVAS, userId: EDDIE, role: "VIEWER" });
    expect(res.status).toBe(503);
    expect(eddie.role).toBe("EDITOR");
    for (const req of held) req.destroy();
  });

  it("never handles a WebSocket upgrade", async () => {
    const outcome = await new Promise<string>((resolve) => {
      const req = httpRequest({
        host: "127.0.0.1",
        port,
        path: INTERNAL_PATHS.membersChanged,
        headers: { Connection: "Upgrade", Upgrade: "websocket", [INTERNAL_SECRET_HEADER]: SECRET },
      });
      req.on("upgrade", () => resolve("upgraded"));
      req.on("response", (res) => resolve(`response ${res.statusCode}`));
      req.on("error", () => resolve("closed"));
      req.end();
    });
    expect(outcome).not.toBe("upgraded");
  });
});

describe("internal listener: effects", () => {
  it("members-changed with a role updates the connections and sends role_changed", async () => {
    const res = await post({ canvasId: CANVAS, userId: EDDIE, role: "VIEWER" });
    expect(res.status).toBe(204);
    expect(eddie.role).toBe("VIEWER");
    expect(eddie.ofType("role_changed")).toEqual([
      { type: "role_changed", payload: { role: "VIEWER" } },
    ]);
  });

  it("members-changed removed: error REMOVED, then 4403", async () => {
    expect((await post({ canvasId: CANVAS, userId: EDDIE, removed: true })).status).toBe(204);
    expect(eddie.ofType("error").map((m) => m.payload.code)).toEqual(["REMOVED"]);
    expect(eddie.closed?.code).toBe(WS_CLOSE.FORBIDDEN);
  });

  it("ignores any request that would change an OWNER", async () => {
    expect((await post({ canvasId: CANVAS, userId: OLIVE, role: "VIEWER" })).status).toBe(204);
    expect((await post({ canvasId: CANVAS, userId: OLIVE, removed: true })).status).toBe(204);
    expect(olive.role).toBe("OWNER");
    expect(olive.closed).toBeUndefined();
    expect(olive.ofType("role_changed")).toEqual([]);
  });

  it("canvas-deleted closes every client with 4404", async () => {
    const res = await post({ canvasId: CANVAS }, { path: INTERNAL_PATHS.canvasDeleted });
    expect(res.status).toBe(204);
    expect(eddie.closed?.code).toBe(WS_CLOSE.NOT_FOUND);
    expect(olive.closed?.code).toBe(WS_CLOSE.NOT_FOUND);
    expect(rooms.size()).toBe(0);
  });

  it("logs ids only: never the secret or the body", async () => {
    await post({ canvasId: CANVAS, userId: EDDIE, role: "VIEWER" });
    await post({ canvasId: CANVAS, secretish: "do-not-log-me" }, { secret: "wrong-secret-value" });
    const all = logLines.join("\n");
    expect(all).toContain(CANVAS);
    expect(all).not.toContain(SECRET);
    expect(all).not.toContain("wrong-secret-value");
    expect(all).not.toContain("do-not-log-me");
  });
});
