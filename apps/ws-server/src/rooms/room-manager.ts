import { canvasElementSchema, type CanvasElement, type Role } from "@repo/common";
import type { Logger } from "pino";
import type { Clock, TimerHandle } from "../clock.js";
import type { RoomStore } from "../store/types.js";
import type { FlushTimings } from "./flush-scheduler.js";
import { createRoom, type Room, type RoomClient } from "./room.js";
import type { SceneLimits } from "./scene.js";

export const EMPTY_ROOM_TTL_MS = 30_000;

type RoomManagerOptions = {
  store: RoomStore;
  clock: Clock;
  logger: Logger;
  limits?: SceneLimits;
  flushTimings?: FlushTimings;
  emptyRoomTtlMs?: number;
};

export type RoomManager = ReturnType<typeof createRoomManager>;

/**
 * All live rooms of this process (LLD 6.5). v1 runs ONE WS instance: rooms are in memory.
 * The first join loads the canvas (concurrent first joins share one load; a failed load is
 * not kept, so nothing is ever flushed from it). An empty room is flushed, then dropped
 * after 30 s unless someone joins again.
 */
export function createRoomManager({
  store,
  clock,
  logger,
  limits,
  flushTimings,
  emptyRoomTtlMs = EMPTY_ROOM_TTL_MS,
}: RoomManagerOptions) {
  const rooms = new Map<string, Room>();
  const loading = new Map<string, Promise<Room | null>>();
  const dropTimers = new Map<string, TimerHandle>();
  const roomOf = new Map<RoomClient, Room>();

  function cancelDrop(canvasId: string) {
    clock.clearTimeout(dropTimers.get(canvasId));
    dropTimers.delete(canvasId);
  }

  function forget(room: Room) {
    cancelDrop(room.canvasId);
    if (rooms.get(room.canvasId) === room) rooms.delete(room.canvasId);
    for (const [client, clientRoom] of roomOf) if (clientRoom === room) roomOf.delete(client);
    room.dispose();
  }

  const isCurrentAndEmpty = (room: Room) => rooms.get(room.canvasId) === room && room.size() === 0;

  function armDrop(room: Room) {
    cancelDrop(room.canvasId);
    const timer = clock.setTimeout(() => {
      dropTimers.delete(room.canvasId);
      void (async () => {
        if (!isCurrentAndEmpty(room)) return;
        if (room.isDirty() || room.isFlushing()) await room.flushNow();
        if (!isCurrentAndEmpty(room)) return;
        // Not saved yet (the database is failing): keep the data, try again later.
        if (room.isDirty()) armDrop(room);
        else forget(room);
      })();
    }, emptyRoomTtlMs);
    dropTimers.set(room.canvasId, timer);
  }

  async function loadRoom(canvasId: string): Promise<Room | null> {
    const stored = await store.load(canvasId);
    if (stored === null) return null;
    const elements: CanvasElement[] = [];
    for (const item of stored) {
      const parsed = canvasElementSchema.safeParse(item);
      if (parsed.success) elements.push(parsed.data);
    }
    const dropped = stored.length - elements.length;
    if (dropped > 0) logger.warn({ canvasId, dropped }, "Dropped invalid stored elements");
    const room = createRoom({
      canvasId,
      elements,
      store,
      clock,
      logger,
      limits,
      flushTimings,
      onMissing: () => forget(room),
    });
    rooms.set(canvasId, room);
    return room;
  }

  function getOrLoad(canvasId: string): Promise<Room | null> {
    const existing = rooms.get(canvasId);
    if (existing) return Promise.resolve(existing);
    let pending = loading.get(canvasId);
    if (!pending) {
      pending = loadRoom(canvasId).finally(() => loading.delete(canvasId));
      loading.set(canvasId, pending);
    }
    return pending;
  }

  return {
    /** Adds the client (membership already checked) and sends room_state. Null: no canvas. */
    async join(client: RoomClient, canvasId: string): Promise<Room | null> {
      const room = await getOrLoad(canvasId);
      if (!room) return null;
      cancelDrop(canvasId);
      room.addClient(client);
      roomOf.set(client, room);
      return room;
    },

    leave(client: RoomClient) {
      const room = roomOf.get(client);
      if (!room) return;
      roomOf.delete(client);
      room.removeClient(client);
      if (room.size() > 0) return;
      armDrop(room);
      void room.flushNow();
    },

    /** A user's role changed: their connections in the live room (Room.changeRole); 0 if none. */
    changeRole(canvasId: string, userId: string, role: Role): number {
      return rooms.get(canvasId)?.changeRole(userId, role) ?? 0;
    },

    size: () => rooms.size,

    /** Every dirty room, at once (shutdown). Failures are logged by the rooms. */
    async flushAll(): Promise<void> {
      await Promise.allSettled([...rooms.values()].map((room) => room.flushNow()));
    },

    closeAll(code: number, reason: string) {
      for (const room of rooms.values()) {
        for (const client of room.clientList()) client.close(code, reason);
      }
    },

    dispose() {
      for (const room of [...rooms.values()]) forget(room);
    },
  };
}
