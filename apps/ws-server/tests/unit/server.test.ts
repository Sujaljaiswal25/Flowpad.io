import { Writable } from "node:stream";
import type { ServerMessage } from "@repo/common";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createTicketVerifier } from "../../src/auth/ticket.js";
import { systemClock, type Clock } from "../../src/clock.js";
import { createLogger } from "../../src/logger.js";
import { createWsServer, type WsServer } from "../../src/server.js";
import { image, MALICIOUS_SRCS, rect } from "../fixtures/elements.js";
import { createFakeStore, type FakeStore } from "../fixtures/fakes.js";
import { signTicket, TEST_SECRET } from "../fixtures/tickets.js";

// A real server on a random port with a fake store (no database), driven by the ws client.

const WEB_ORIGIN = "http://localhost:3000";
const CANVAS = "cmb1x2y3z0000abcd1234efgh";

let store: FakeStore;
let server: WsServer;
let port: number;
let logLines: string[];

async function startServer(clock: Clock = systemClock) {
  logLines = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logLines.push(chunk.toString());
      callback();
    },
  });
  server = createWsServer({
    webOrigin: `${WEB_ORIGIN}/`,
    ticketVerifier: createTicketVerifier({ secret: TEST_SECRET, clock: systemClock }),
    store,
    logger: createLogger({ level: "debug", destination }),
    clock,
    timings: {
      joinTimeoutMs: 1000,
      flush: { debounceMs: 20, maxWaitMs: 100, retryBaseMs: 20, retryMaxMs: 100 },
    },
  });
  port = await server.listen(0, "127.0.0.1");
}

beforeEach(async () => {
  store = createFakeStore();
  store.canvases.set(CANVAS, [rect("a")]);
  store.addMember(CANVAS, "editor", "EDITOR", "Eddie");
  store.addMember(CANVAS, "viewer", "VIEWER", "Vera");
  await startServer();
});

afterEach(async () => {
  await server.close();
});

type Client = {
  ws: WebSocket;
  messages: ServerMessage[];
  next<T extends ServerMessage["type"]>(type: T): Promise<Extract<ServerMessage, { type: T }>>;
  closed: Promise<{ code: number; reason: string }>;
  send(message: unknown): void;
  sendRaw(text: string): void;
};

function connect(ticket: string, origin: string | undefined = WEB_ORIGIN): Client {
  const ws = new WebSocket(
    `ws://127.0.0.1:${port}/ws?ticket=${encodeURIComponent(ticket)}`,
    origin ? { origin } : {},
  );
  const messages: ServerMessage[] = [];
  const waiters: { type: string; resolve: (m: ServerMessage) => void }[] = [];
  let seen = 0;
  ws.on("message", (data) => {
    const message = JSON.parse(String(data)) as ServerMessage;
    messages.push(message);
    const index = waiters.findIndex((w) => w.type === message.type);
    if (index >= 0) waiters.splice(index, 1)[0]!.resolve(message);
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    ws.on("close", (code, reason) => resolve({ code, reason: String(reason) }));
  });
  const opened = new Promise<void>((resolve) => ws.on("open", () => resolve()));
  return {
    ws,
    messages,
    next(type) {
      // Messages already received count, in order.
      const found = messages.slice(seen).find((m) => m.type === type);
      if (found) {
        seen = messages.indexOf(found) + 1;
        return Promise.resolve(found as never);
      }
      return new Promise((resolve) =>
        waiters.push({
          type,
          resolve: (m) => {
            seen = messages.indexOf(m) + 1;
            resolve(m as never);
          },
        }),
      );
    },
    closed,
    send(message) {
      void opened.then(() => ws.send(JSON.stringify(message)));
    },
    sendRaw(text) {
      void opened.then(() => ws.send(text));
    },
  };
}

const join = (client: Client, canvasId = CANVAS) =>
  client.send({ type: "join_room", payload: { canvasId } });

const update = (client: Client, elements: unknown[]) =>
  client.send({ type: "elements_update", payload: { elements } });

describe("ws server (integration, fake store)", () => {
  it("joins, saves an update, and serves it again after a reconnect", async () => {
    const first = connect(await signTicket("editor"));
    join(first);
    const state = await first.next("room_state");
    expect(state.payload).toMatchObject({
      canvasId: CANVAS,
      role: "EDITOR",
      elements: [rect("a")],
    });
    expect(state.payload.users).toEqual([
      { userId: "editor", name: "Eddie", color: expect.any(String) },
    ]);

    update(first, [rect("b")]);
    const saved = await first.next("saved");
    expect(saved.payload.ack).toBe(1);
    expect((store.canvases.get(CANVAS) as { id: string }[]).map((e) => e.id)).toEqual(["a", "b"]);
    first.ws.close();
    await first.closed;

    const second = connect(await signTicket("editor"));
    join(second);
    const again = await second.next("room_state");
    expect(again.payload.elements.map((e) => e.id)).toEqual(["a", "b"]);
    second.ws.close();
  });

  it("broadcasts to the others and rejects a viewer's update with FORBIDDEN", async () => {
    const editor = connect(await signTicket("editor"));
    const viewer = connect(await signTicket("viewer"));
    join(editor);
    join(viewer);
    await editor.next("room_state");
    expect((await viewer.next("room_state")).payload.role).toBe("VIEWER");

    update(viewer, [rect("from-viewer")]);
    expect((await viewer.next("error")).payload.code).toBe("FORBIDDEN");

    update(editor, [rect("from-editor")]);
    const broadcast = await viewer.next("elements_update");
    expect(broadcast.payload).toEqual({ from: "editor", elements: [rect("from-editor")] });
    // The viewer's dropped message does not count: its ack stays 0.
    expect((await viewer.next("saved")).payload.ack).toBe(0);
    const stored = (store.canvases.get(CANVAS) as { id: string }[]).map((e) => e.id);
    expect(stored).toEqual(["a", "from-editor"]);
    expect(editor.messages.some((m) => m.type === "elements_update")).toBe(false);
  });

  it("accepts an OWNER's update like an editor's", async () => {
    store.addMember(CANVAS, "owner", "OWNER", "Olive");
    const owner = connect(await signTicket("owner"));
    join(owner);
    expect((await owner.next("room_state")).payload.role).toBe("OWNER");

    update(owner, [rect("from-owner")]);
    expect((await owner.next("saved")).payload.ack).toBe(1);
    expect(owner.messages.some((m) => m.type === "error")).toBe(false);
    const stored = (store.canvases.get(CANVAS) as { id: string }[]).map((e) => e.id);
    expect(stored).toEqual(["a", "from-owner"]);
  });

  it("relays a viewer's cursor to the others (no echo) and its cursor_leave as cursor_left", async () => {
    const editor = connect(await signTicket("editor"));
    const viewer = connect(await signTicket("viewer"));
    join(editor);
    await editor.next("room_state");
    join(viewer);
    await viewer.next("room_state");

    viewer.send({ type: "cursor_move", payload: { x: 12.5, y: -3 } });
    expect((await editor.next("cursor_update")).payload).toEqual({
      userId: "viewer",
      x: 12.5,
      y: -3,
    });
    viewer.send({ type: "cursor_leave", payload: {} });
    expect((await editor.next("cursor_left")).payload).toEqual({ userId: "viewer" });

    editor.send({ type: "cursor_move", payload: { x: 1, y: 2 } });
    await viewer.next("cursor_update");
    expect(viewer.messages.filter((m) => m.type === "cursor_update")).toHaveLength(1);
    expect(editor.messages.filter((m) => m.type === "cursor_update")).toHaveLength(1);
    expect(viewer.messages.some((m) => m.type === "error")).toBe(false);
  });

  it("relays a viewer's laser pointer to the others: laser true while down, absent after", async () => {
    const editor = connect(await signTicket("editor"));
    const viewer = connect(await signTicket("viewer"));
    join(editor);
    await editor.next("room_state");
    join(viewer);
    await viewer.next("room_state");

    viewer.send({ type: "cursor_move", payload: { x: 1, y: 2, laser: true } });
    expect((await editor.next("cursor_update")).payload).toEqual({
      userId: "viewer",
      x: 1,
      y: 2,
      laser: true,
    });
    viewer.send({ type: "cursor_move", payload: { x: 3, y: 4, laser: false } });
    expect((await editor.next("cursor_update")).payload).toEqual({ userId: "viewer", x: 3, y: 4 });
    expect(viewer.messages.some((m) => m.type === "error")).toBe(false);
  });

  it("ignores cursors before the join, silently and without a violation", async () => {
    const early = connect(await signTicket("editor"));
    const other = connect(await signTicket("viewer"));
    join(other);
    await other.next("room_state");
    for (let i = 0; i < 5; i++) {
      early.send({ type: "cursor_move", payload: { x: i, y: i } });
      early.send({ type: "cursor_leave", payload: {} });
    }
    join(early);
    await early.next("room_state");
    early.send({ type: "cursor_move", payload: { x: 99, y: 99 } });
    expect((await other.next("cursor_update")).payload.x).toBe(99);
    expect(early.messages.some((m) => m.type === "error")).toBe(false);
  });

  it("drops cursors over 30 per second silently (cursor_leave shares the bucket), never closing", async () => {
    await server.close();
    const frozen = Date.now();
    await startServer({ ...systemClock, now: () => frozen });
    const sender = connect(await signTicket("editor"));
    const receiver = connect(await signTicket("viewer"));
    join(sender);
    await sender.next("room_state");
    join(receiver);
    await receiver.next("room_state");
    for (let i = 0; i < 40; i++) sender.send({ type: "cursor_move", payload: { x: i, y: 0 } });
    for (let i = 0; i < 5; i++) sender.send({ type: "cursor_leave", payload: {} });
    // An update afterwards proves the connection is alive and everything before it was handled.
    update(sender, [rect("after")]);
    await receiver.next("elements_update");
    expect(receiver.messages.filter((m) => m.type === "cursor_update")).toHaveLength(30);
    expect(receiver.messages.some((m) => m.type === "cursor_left")).toBe(false);
    expect(sender.messages.some((m) => m.type === "error")).toBe(false);
    expect(sender.ws.readyState).toBe(WebSocket.OPEN);
  });

  it("closes a bad ticket with 4401, and a reused one too", async () => {
    expect((await connect("not-a-ticket").closed).code).toBe(4401);
    const wrongSecret = await signTicket("editor", { secret: "x".repeat(40) });
    expect((await connect(wrongSecret).closed).code).toBe(4401);
    const ticket = await signTicket("editor");
    const ok = connect(ticket);
    join(ok);
    await ok.next("room_state");
    expect((await connect(ticket).closed).code).toBe(4401);
  });

  it("closes with 4404 for a non-member and for a missing canvas alike", async () => {
    const stranger = connect(await signTicket("stranger"));
    join(stranger);
    const missing = connect(await signTicket("editor"));
    join(missing, "c000000000000000000000000");
    const [a, b] = await Promise.all([stranger.closed, missing.closed]);
    expect([a.code, b.code]).toEqual([4404, 4404]);
    expect(a.reason).toBe(b.reason);
    expect(store.load).not.toHaveBeenCalled();
  });

  it("rejects a wrong Origin with HTTP 403 before the upgrade; a missing Origin is allowed", async () => {
    const status = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?ticket=x`, {
        origin: "http://evil.test",
      });
      ws.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
      ws.on("error", () => undefined);
    });
    expect(status).toBe(403);
    const noOrigin = connect(await signTicket("editor"), undefined);
    join(noOrigin);
    expect((await noOrigin.next("room_state")).payload.canvasId).toBe(CANVAS);
    noOrigin.ws.close();
  });

  it("only upgrades on /ws", async () => {
    const status = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/other`, { origin: WEB_ORIGIN });
      ws.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
      ws.on("error", () => undefined);
    });
    expect(status).toBe(404);
  });

  it("handles messages in order: update before join is NOT_IN_ROOM, a second join is ALREADY_IN_ROOM", async () => {
    let releaseLoad: () => void = () => undefined;
    store.load.mockImplementationOnce(async (canvasId) => {
      await new Promise<void>((resolve) => (releaseLoad = resolve));
      return store.canvases.get(canvasId) ?? null;
    });
    const client = connect(await signTicket("editor"));
    update(client, [rect("too-early")]);
    expect((await client.next("error")).payload.code).toBe("NOT_IN_ROOM");
    join(client);
    join(client); // arrives while the first join is still loading
    await new Promise((resolve) => setTimeout(resolve, 50));
    releaseLoad();
    await client.next("room_state");
    expect((await client.next("error")).payload.code).toBe("ALREADY_IN_ROOM");
    expect(store.load).toHaveBeenCalledTimes(1);
    client.ws.close();
  });

  it("closes with 4408 without a join_room in time", async () => {
    const client = connect(await signTicket("editor"));
    expect((await client.closed).code).toBe(4408);
  });

  it("checks every edit after a downgrade against the NEW role", async () => {
    const editor = connect(await signTicket("editor"));
    const watcher = connect(await signTicket("viewer"));
    join(editor);
    join(watcher);
    await editor.next("room_state");
    await watcher.next("room_state");

    expect(server.rooms.changeRole(CANVAS, "editor", "VIEWER")).toBe(1);
    expect((await editor.next("role_changed")).payload).toEqual({ role: "VIEWER" });
    // The edit is queued behind another message on the same connection.
    editor.send({ type: "cursor_move", payload: { x: 1, y: 1 } });
    update(editor, [rect("after-downgrade")]);
    expect((await editor.next("error")).payload.code).toBe("FORBIDDEN");

    expect(watcher.messages.some((m) => m.type === "elements_update")).toBe(false);
    await server.rooms.flushAll();
    const stored = (store.canvases.get(CANVAS) as { id: string }[]).map((e) => e.id);
    expect(stored).toEqual(["a"]);
  });

  it("a removed member gets REMOVED, is closed with 4403, and a reconnect is refused", async () => {
    const editor = connect(await signTicket("editor"));
    const watcher = connect(await signTicket("viewer"));
    join(editor);
    await editor.next("room_state");
    join(watcher);
    await watcher.next("room_state");

    store.members.delete(`${CANVAS}:editor`); // The HTTP server's delete committed.
    expect(server.rooms.removeUser(CANVAS, "editor")).toBe(1);
    expect((await editor.next("error")).payload.code).toBe("REMOVED");
    expect((await editor.closed).code).toBe(4403);
    expect((await watcher.next("user_left")).payload.userId).toBe("editor");

    const again = connect(await signTicket("editor"));
    join(again);
    expect((await again.closed).code).toBe(4404);
  });

  it("counts FORBIDDEN as a violation: more than 3 closes with 4429", async () => {
    const viewer = connect(await signTicket("viewer"));
    join(viewer);
    await viewer.next("room_state");
    for (let i = 0; i < 4; i++) update(viewer, [rect(`v${i}`)]);
    expect((await viewer.closed).code).toBe(4429);
    const errors = viewer.messages.filter((m) => m.type === "error");
    expect(errors.map((m) => m.payload.code)).toEqual(Array(4).fill("FORBIDDEN"));
  });

  it("closes with 1000 on leave_room", async () => {
    const client = connect(await signTicket("editor"));
    join(client);
    await client.next("room_state");
    client.send({ type: "leave_room", payload: {} });
    expect((await client.closed).code).toBe(1000);
  });

  it("rate limits elements_update and closes with 4429 after more than 3 violations", async () => {
    // A frozen clock: the bucket never refills, however slowly the messages arrive.
    await server.close();
    const frozen = Date.now();
    await startServer({ ...systemClock, now: () => frozen });
    const client = connect(await signTicket("editor"));
    join(client);
    await client.next("room_state");
    for (let i = 0; i < 54; i++) update(client, [rect(`r${i}`)]);
    const { code } = await client.closed;
    expect(code).toBe(4429);
    const errors = client.messages.filter((m) => m.type === "error");
    expect(errors.map((m) => m.payload.code)).toEqual(Array(4).fill("RATE_LIMITED"));
  });

  it("answers invalid messages with VALIDATION_ERROR and closes after more than 3", async () => {
    const client = connect(await signTicket("editor"));
    const bad = [
      "{oops",
      '{"type":"nope","payload":{}}',
      "[]",
      '{"type":"cursor_move","payload":{}}',
    ];
    for (const text of bad) client.sendRaw(text);
    expect((await client.closed).code).toBe(4429);
    expect(client.messages.filter((m) => m.type === "error").map((m) => m.payload.code)).toEqual(
      Array(4).fill("VALIDATION_ERROR"),
    );
  });

  it("refuses an image with a malicious src (VALIDATION_ERROR), stores and relays nothing", async () => {
    const editor = connect(await signTicket("editor"));
    const other = connect(await signTicket("viewer"));
    join(editor);
    join(other);
    await editor.next("room_state");
    await other.next("room_state");

    // Three violations at most (a fourth closes with 4429); every bad src is in one of them.
    update(editor, [image("bad0", MALICIOUS_SRCS[0])]);
    update(editor, [
      rect("ok-but-same-message"),
      ...MALICIOUS_SRCS.slice(1, 3).map((src, i) => image(`bad${i + 1}`, src)),
    ]);
    update(
      editor,
      MALICIOUS_SRCS.slice(3).map((src, i) => image(`bad${i + 3}`, src)),
    );
    update(editor, [image("good")]);
    const saved = await editor.next("saved");

    expect(editor.messages.filter((m) => m.type === "error").map((m) => m.payload.code)).toEqual(
      Array(3).fill("VALIDATION_ERROR"),
    );
    expect(saved.payload.ack).toBe(1);
    const stored = (store.canvases.get(CANVAS) as { id: string }[]).map((e) => e.id);
    expect(stored).toEqual(["a", "good"]);
    const relayed = other.messages.flatMap((m) =>
      m.type === "elements_update" ? m.payload.elements : [],
    );
    expect(relayed.map((e) => e.id)).toEqual(["good"]);
  });

  it("never logs the ticket", async () => {
    const ticket = await signTicket("editor");
    const client = connect(ticket);
    join(client);
    await client.next("room_state");
    await connect(ticket).closed; // reused: rejected and logged
    await connect(`${ticket}x`).closed;
    client.ws.close();
    await client.closed;
    const output = logLines.join("\n");
    expect(output).toContain("Joined room");
    expect(output).toContain("Rejected a bad or used ticket");
    expect(output).not.toContain(ticket.split(".")[2]!);
    expect(output).not.toContain("ticket=");
  });
});
