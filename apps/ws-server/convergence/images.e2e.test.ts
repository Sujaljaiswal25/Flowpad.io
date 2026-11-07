import {
  checkImageDataUri,
  createElement,
  ELEMENT_LIMITS,
  WS_MAX_PAYLOAD_BYTES,
  type CanvasElement,
} from "@repo/common";
import pino from "pino";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createSyncSink } from "../../web/features/editor/sync/sync-sink";
import {
  createEditorStore,
  type EditorStoreApi,
} from "../../web/features/editor/store/editor-store";
import {
  MAX_MESSAGE_BYTES,
  WsAdapter,
  type SocketLike,
} from "../../web/features/collaboration/sync/ws-adapter";
import type { SyncStatus } from "../../web/shared/sync/sync-adapter";
import { fakeMeasure } from "../../web/shared/test/fake-measure";
import { createWsServer, type WsServer } from "../src/server.js";
import { createMemoryStore, type MemoryStore } from "./memory-store.js";

// Task I.7, end to end: an image at the schema's maximum src length goes through the REAL
// editor store and WsAdapter, a real server (in process, memory store), a second client, a
// save and a reload (a new server on the same store).

const CANVAS = "cmb1x2y3z0000abcd1234efgh";
const PREFIX = "data:image/png;base64,";

/** A PNG data URI exactly `length` characters long (signature, then filler bytes). */
function pngSrc(length: number): string {
  const chars = length - PREFIX.length;
  const bytes = Buffer.alloc((chars / 4) * 3);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  for (let i = 8; i < bytes.length; i++) bytes[i] = (i * 31) & 255;
  return PREFIX + bytes.toString("base64");
}

/** The schema maximum, rounded down to whole base64 quads. */
const MAX_SRC = pngSrc(
  PREFIX.length + Math.floor((ELEMENT_LIMITS.maxImageSrcLength - PREFIX.length) / 4) * 4,
);

interface Client {
  store: EditorStoreApi;
  adapter: WsAdapter;
  /** Every frame this client sent, as bytes. */
  sentFrames: { type: string; bytes: number; ids: string[] }[];
  status: SyncStatus | null;
}

let memory: MemoryStore;
let server: WsServer | null = null;
const clients: Client[] = [];

async function startServer(): Promise<string> {
  server = createWsServer({
    webOrigin: "http://localhost:3000",
    // The ticket is the user id: tickets are tested elsewhere.
    ticketVerifier: {
      verify: async (ticket) => ({ userId: ticket }),
      usedCount: () => 0,
      dispose() {},
    },
    store: memory.store,
    logger: pino({ level: "silent" }),
    timings: { flush: { debounceMs: 20, maxWaitMs: 100, retryBaseMs: 20, retryMaxMs: 100 } },
  });
  const port = await server.listen(0, "127.0.0.1");
  return `ws://127.0.0.1:${port}/ws`;
}

async function connect(wsUrl: string, userId: string): Promise<Client> {
  const client = { sentFrames: [], status: null } as unknown as Client;
  client.adapter = new WsAdapter({
    canvasId: CANVAS,
    wsUrl,
    getTicket: async () => userId,
    createSocket: (url) => {
      const socket = new WebSocket(url);
      socket.on("error", () => undefined);
      const send = socket.send.bind(socket);
      socket.send = ((data: string) => {
        const message = JSON.parse(data) as {
          type: string;
          payload: { elements?: CanvasElement[] };
        };
        client.sentFrames.push({
          type: message.type,
          bytes: Buffer.byteLength(data),
          ids: (message.payload.elements ?? []).map((element) => element.id),
        });
        send(data);
      }) as typeof socket.send;
      return socket as unknown as SocketLike;
    },
    reconnectDelay: () => 50,
    frameScheduler: {
      schedule: (callback) => setTimeout(callback, 8) as unknown as number,
      cancel: (id) => clearTimeout(id),
    },
    window: new EventTarget(),
    document: Object.assign(new EventTarget(), { visibilityState: "visible" as const }),
  });
  client.store = createEditorStore(client.adapter, { measureText: fakeMeasure, waitForLoad: true });
  client.adapter.attach(createSyncSink(client.store));
  client.adapter.subscribeStatus((status) => (client.status = status));
  const elements = await client.adapter.load();
  if (!client.store.getState().loaded) client.store.getState().hydrate(elements);
  client.store.getState().setViewSize({ width: 1200, height: 800 });
  clients.push(client);
  return client;
}

async function waitFor(check: () => boolean, label: string, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const imagesOf = (client: Client) =>
  [...client.store.getState().elements.values()].filter((element) => element.type === "image");

afterEach(async () => {
  for (const client of clients.splice(0)) client.adapter.dispose();
  await server?.close();
  server = null;
});

describe("images end to end (real store, WsAdapter and server)", () => {
  it("sends a max-size image alone under 512 KB, relays it, saves it and restores it on reload", async () => {
    expect(MAX_SRC.length).toBeLessThanOrEqual(ELEMENT_LIMITS.maxImageSrcLength);
    expect(checkImageDataUri(MAX_SRC).ok).toBe(true);

    memory = createMemoryStore(CANVAS, []);
    memory.setRole("alice", "OWNER");
    memory.setRole("bob", "EDITOR");
    const url = await startServer();
    const alice = await connect(url, "alice");
    const bob = await connect(url, "bob");

    // One flush: three small shapes and the image (more than MAX_MESSAGE_BYTES on its own).
    const shapes = [0, 1, 2].map((i) =>
      createElement({ type: "rectangle", x: i * 50, y: 0, width: 40, height: 40 } as never),
    );
    alice.store.getState().commit(shapes, { history: true });
    const result = alice.store
      .getState()
      .insertImages([{ src: MAX_SRC, width: 2000, height: 1500 }]);
    expect(result).toMatchObject({ status: "inserted", count: 1 });
    const [image] = imagesOf(alice);
    expect(image).toBeDefined();

    // The server accepted everything and saved it (no refusal: "saved" needs every ack).
    await waitFor(() => alice.status === "saved" && memory.persisted().has(image!.id), "saved");
    const updates = alice.sentFrames.filter((frame) => frame.type === "elements_update");
    const imageFrame = updates.find((frame) => frame.ids.includes(image!.id));
    expect(imageFrame?.ids).toEqual([image!.id]); // the oversized element went alone
    expect(imageFrame!.bytes).toBeGreaterThan(MAX_MESSAGE_BYTES);
    for (const frame of updates) expect(frame.bytes).toBeLessThan(WS_MAX_PAYLOAD_BYTES);
    expect(updates.flatMap((frame) => frame.ids).sort()).toEqual(
      [...shapes.map((shape) => shape.id), image!.id].sort(),
    );

    // The second client received it byte for byte.
    await waitFor(() => imagesOf(bob).length === 1, "bob's image");
    expect(imagesOf(bob)[0]).toEqual(image);

    // Reload: a new server on the same store; a new client gets it in room_state.
    const saved = memory.persisted().get(image!.id);
    expect(saved).toEqual(image);
    for (const client of clients.splice(0)) client.adapter.dispose();
    await server!.close();
    const reloaded = await connect(await startServer(), "bob");
    expect(imagesOf(reloaded)).toEqual([image]);
    expect(reloaded.store.getState().elements.size).toBe(4);
  });
});
