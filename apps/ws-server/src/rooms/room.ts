import { WS_CLOSE, type CanvasElement, type Role, type ServerMessage } from "@repo/common";
import type { Logger } from "pino";
import type { Clock } from "../clock.js";
import { errorForLog } from "../logger.js";
import type { RoomStore } from "../store/types.js";
import { createFlushScheduler, type FlushOutcome, type FlushTimings } from "./flush-scheduler.js";
import {
  applyElementsUpdate,
  createScene,
  pruneExpiredTombstones,
  sceneElements,
  type SceneLimits,
} from "./scene.js";

/** One connection in a room, as the room sees it (connection.ts implements it). */
export interface RoomClient {
  readonly userId: string;
  readonly name: string;
  readonly color: string;
  /** Read from CanvasMember at join time, never from the client. */
  readonly role: Role;
  send(message: ServerMessage): void;
  /** For broadcasts: a client too far behind (send buffer over the limit) is closed instead. */
  sendBroadcast(message: ServerMessage): void;
  close(code: number, reason: string): void;
}

export type UpdateResult = { ok: true } | { ok: false; code: "CANVAS_FULL" };

type RoomOptions = {
  canvasId: string;
  elements: CanvasElement[];
  store: RoomStore;
  clock: Clock;
  logger: Logger;
  limits?: SceneLimits;
  flushTimings?: FlushTimings;
  /** The canvas was deleted: the room has closed its clients; the manager drops it. */
  onMissing: () => void;
};

export type Room = ReturnType<typeof createRoom>;

/** A live canvas (LLD 6.5): the scene in memory, its clients, and its flush schedule. */
export function createRoom({
  canvasId,
  elements,
  store,
  clock,
  logger,
  limits,
  flushTimings,
  onMissing,
}: RoomOptions) {
  let scene = createScene(elements);
  /** Per client: elements_update messages applied so far (the `ack` in `saved`). */
  const clients = new Map<RoomClient, { applied: number }>();
  const log = logger.child({ canvasId });

  async function flush(): Promise<FlushOutcome> {
    // Snapshot at the start: changes from here on stay dirty for the next flush.
    const now = clock.now();
    const pruned = pruneExpiredTombstones(scene, now);
    scene = pruned.scene;
    const snapshot = sceneElements(scene);
    const acks = new Map([...clients].map(([client, state]) => [client, state.applied]));
    const at = new Date(now);
    const outcome = await store.save(canvasId, snapshot, at);
    if (outcome === "saved") {
      log.debug({ elements: snapshot.length, pruned: pruned.pruned }, "Room saved");
      for (const client of clients.keys()) {
        // A client that joined during the flush had nothing applied before it began.
        const ack = acks.get(client) ?? 0;
        client.send({ type: "saved", payload: { at: at.toISOString(), ack } });
      }
    }
    return outcome;
  }

  const scheduler = createFlushScheduler({
    clock,
    flush,
    timings: flushTimings,
    onFailure: (error, attempt, retryInMs) =>
      log.error({ err: errorForLog(error), attempt, retryInMs }, "Room flush failed"),
    onMissing: () => {
      log.info("Canvas no longer exists; closing its room");
      for (const client of clients.keys()) client.close(WS_CLOSE.NOT_FOUND, "Canvas not found.");
      clients.clear();
      onMissing();
    },
  });

  return {
    canvasId,

    /** Adds the client and sends it the full scene. */
    addClient(client: RoomClient) {
      clients.set(client, { applied: 0 });
      client.send({
        type: "room_state",
        payload: {
          canvasId,
          role: client.role,
          elements: sceneElements(scene),
          // TODO(phase 4): presence (every user in the room, user_joined / user_left).
          users: [{ userId: client.userId, name: client.name, color: client.color }],
        },
      });
    },

    removeClient(client: RoomClient) {
      clients.delete(client);
    },

    has: (client: RoomClient) => clients.has(client),
    size: () => clients.size,
    clientList: () => [...clients.keys()],

    /**
     * Merges one elements_update from `client` (role already checked): accepted elements go
     * to the other clients, server copies of stale ones back to the sender (LLD 6.6).
     * Counts toward the sender's ack and marks the room dirty, even when every element was
     * stale, so the sender still gets a `saved` with its ack.
     */
    applyUpdate(client: RoomClient, incoming: CanvasElement[]): UpdateResult {
      const state = clients.get(client);
      if (!state) return { ok: true };
      const result = applyElementsUpdate(scene, incoming, limits);
      if (!result.ok) return result;
      scene = result.scene;
      state.applied++;
      if (result.accepted.length > 0) {
        const message: ServerMessage = {
          type: "elements_update",
          payload: { from: client.userId, elements: result.accepted },
        };
        for (const other of clients.keys()) if (other !== client) other.sendBroadcast(message);
      }
      if (result.rejected.length > 0) {
        client.send({
          type: "elements_update",
          payload: { from: "server", elements: result.rejected },
        });
      }
      scheduler.markDirty();
      return { ok: true };
    },

    flushNow: () => scheduler.flushNow(),
    isDirty: () => scheduler.isDirty(),
    isFlushing: () => scheduler.isFlushing(),
    dispose: () => scheduler.dispose(),
  };
}
