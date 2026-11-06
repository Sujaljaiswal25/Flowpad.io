import {
  canvasElementSchema,
  hasRole,
  WS_CLOSE,
  type CanvasElement,
  type Role,
} from "@repo/common";
import type { Logger } from "pino";
import type { Clock, TimerHandle } from "../clock.js";
import { errorForLog } from "../logger.js";
import type { RoomStore } from "../store/types.js";
import type { FlushTimings } from "./flush-scheduler.js";
import { createRoom, type Room, type RoomClient } from "./room.js";
import type { SceneLimits } from "./scene.js";

export const EMPTY_ROOM_TTL_MS = 30_000;
/** How often connected users are checked against the database (lost notifications). */
export const MEMBERSHIP_RECHECK_MS = 5 * 60_000;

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

  async function recheckMemberships(): Promise<void> {
    for (const room of [...rooms.values()]) {
      // One query per connected user (a user with several tabs counts once).
      const users = new Map<string, Role>();
      for (const client of room.clientList()) users.set(client.userId, client.role);
      for (const [userId, role] of users) {
        let membership;
        try {
          membership = await store.getMembership(userId, room.canvasId);
        } catch (error) {
          logger.warn(
            { err: errorForLog(error), canvasId: room.canvasId },
            "Membership re-check failed",
          );
          continue;
        }
        if (rooms.get(room.canvasId) !== room) break; // Dropped meanwhile.
        if (!membership) room.removeUser(userId);
        else if (membership.role !== role) room.changeRole(userId, membership.role);
      }
    }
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
      if (room.size() > 0) {
        // An editor's tab is gone: its unsaved changes may now live only in this room (no
        // one left to resend them after a crash), so save now instead of after the debounce.
        if (hasRole(client.role, "EDITOR") && room.isDirty()) void room.flushNow();
        return;
      }
      armDrop(room);
      void room.flushNow();
    },

    /** A user's role changed: their connections in the live room (Room.changeRole); 0 if none. */
    changeRole(canvasId: string, userId: string, role: Role): number {
      return rooms.get(canvasId)?.changeRole(userId, role) ?? 0;
    },

    /** A user was removed or left: their connections close with 4403 (Room.removeUser). */
    removeUser(canvasId: string, userId: string): number {
      return rooms.get(canvasId)?.removeUser(userId) ?? 0;
    },

    /**
     * The canvas was deleted: every client closes with 4404 and the room is dropped WITHOUT
     * saving (the row is gone; a flush would only find it missing). Returns the client count.
     */
    deleteCanvas(canvasId: string): number {
      const room = rooms.get(canvasId);
      if (!room) return 0;
      const list = room.clientList();
      forget(room);
      for (const client of list) client.close(WS_CLOSE.NOT_FOUND, "Canvas deleted.");
      logger.info({ canvasId, connections: list.length }, "Canvas deleted; room closed");
      return list.length;
    },

    /**
     * Every MEMBERSHIP_RECHECK_MS, compares each connected user with the database: a gone
     * membership closes their connections (4403), a different role is applied. Catches lost
     * internal notifications. Returns a stop function.
     */
    startMembershipRecheck(intervalMs = MEMBERSHIP_RECHECK_MS): () => void {
      let running = false;
      const timer = clock.setInterval(() => {
        if (running) return;
        running = true;
        void recheckMemberships().finally(() => (running = false));
      }, intervalMs);
      return () => clock.clearInterval(timer);
    },

    size: () => rooms.size,

    /** What this manager holds (leak checks: all zero once every room is dropped). */
    stats: () => ({
      rooms: rooms.size,
      loading: loading.size,
      dropTimers: dropTimers.size,
      clients: roomOf.size,
      flushTimers: [...rooms.values()].filter((room) => room.hasFlushTimer()).length,
    }),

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
