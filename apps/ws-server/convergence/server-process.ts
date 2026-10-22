import type { CanvasElement } from "@repo/common";
import { pino } from "pino";
import type { SceneLimits } from "../src/rooms/scene.js";
import { createWsServer, type WsServer } from "../src/server.js";
import type { RoomStore } from "../src/store/types.js";
import type { ServerTimings } from "./scenario.js";

// The ws-server alone in a child process (child-server.ts starts it): its heap is measured
// on its own, and SIGKILL is a real kill without SIGTERM. The database (RoomStore) and the
// ticket check stay in the harness process, over IPC, so they survive the kill.

type Reply = { resolve(value: unknown): void; reject(error: Error): void };
const replies = new Map<number, Reply>();
let nextId = 0;

function rpc<T>(method: string, ...args: unknown[]): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = ++nextId;
    replies.set(id, { resolve: resolve as (value: unknown) => void, reject });
    process.send!({ type: "rpc", id, method, args });
  });
}

const store: RoomStore = {
  load: (canvasId) => rpc<CanvasElement[] | null>("load", canvasId),
  save: (canvasId, elements, at) => rpc("save", canvasId, elements, at.getTime()),
  getMembership: (userId, canvasId) => rpc("getMembership", userId, canvasId),
};

let server: WsServer | null = null;

type Message =
  | { type: "rpc-result"; id: number; result?: unknown; error?: string }
  | { type: "init"; timings: ServerTimings; limits?: SceneLimits }
  | { type: "stats"; id: number; gc: boolean };

process.on("message", (message: Message) => {
  if (message.type === "rpc-result") {
    const reply = replies.get(message.id);
    replies.delete(message.id);
    if (message.error !== undefined) reply?.reject(new Error(message.error));
    else reply?.resolve(message.result);
    return;
  }
  if (message.type === "init") {
    server = createWsServer({
      webOrigin: "http://localhost:3000",
      ticketVerifier: {
        verify: (ticket) => rpc<{ userId: string } | null>("verify", ticket),
        usedCount: () => 0,
        dispose: () => undefined,
      },
      store,
      logger: pino({ level: "silent" }),
      timings: message.timings,
      limits: message.limits,
    });
    void server.listen(0, "127.0.0.1").then((port) => process.send!({ type: "ready", port }));
    return;
  }
  if (message.type === "stats") {
    const gc = (globalThis as { gc?: () => void }).gc;
    if (message.gc && gc) gc();
    process.send!({
      type: "stats",
      id: message.id,
      memory: process.memoryUsage(),
      server: server?.stats() ?? null,
    });
  }
});

// The harness went away: never outlive it.
process.on("disconnect", () => process.exit(0));
