import {
  WS_CLOSE,
  WS_MAX_ROOM_USERS,
  isCursorInRange,
  serverMessageSchema,
  type CanvasElement,
  type Role,
  type RoomUser,
  type ServerMessage,
} from "@repo/common";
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
  /** Read from CanvasMember at join time, never from the client; changed by setRole. */
  readonly role: Role;
  /**
   * The owner changed this user's role: every later message is checked against it. A closed
   * connection ignores it.
   */
  setRole(role: Role): void;
  send(message: ServerMessage): void;
  /** For broadcasts: a client too far behind (send buffer over the limit) is closed instead. */
  sendBroadcast(message: ServerMessage): void;
  close(code: number, reason: string): void;
}

const toRoomUser = ({ userId, name, color }: RoomClient): RoomUser => ({ userId, name, color });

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

  const hasUser = (userId: string) => [...clients.keys()].some((c) => c.userId === userId);
  /**
   * Users removed from the canvas while in this room. A role change for them arriving later
   * (stale, or racing the close) is ignored until they join again, which re-checks the
   * database membership.
   */
  const removedUsers = new Set<string>();

  /**
   * To every connection of another user: not the sender, nor the sender's own other tabs
   * (they would draw the user's own cursor). Through sendBroadcast, so a client too far
   * behind is closed instead of buffering more. A room with no one else sends nothing.
   */
  function sendToOtherUsers(sender: RoomClient, message: ServerMessage) {
    for (const other of clients.keys()) {
      if (other.userId !== sender.userId) other.sendBroadcast(message);
    }
  }

  /** One entry per user (several tabs count once), in the order they first joined. */
  function roomUsers(): RoomUser[] {
    const users = new Map<string, RoomUser>();
    for (const client of clients.keys()) {
      if (!users.has(client.userId)) users.set(client.userId, toRoomUser(client));
    }
    return [...users.values()];
  }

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

    /**
     * Adds the client and sends it the full scene and everyone online. The others hear
     * user_joined only for the user's first connection (a second tab is not news).
     */
    addClient(client: RoomClient) {
      const isNewUser = !hasUser(client.userId);
      removedUsers.delete(client.userId); // A member again: the join checked the database.
      clients.set(client, { applied: 0 });
      client.send({
        type: "room_state",
        payload: {
          canvasId,
          role: client.role,
          elements: sceneElements(scene),
          users: roomUsers().slice(0, WS_MAX_ROOM_USERS),
        },
      });
      if (!isNewUser) return;
      const joined: ServerMessage = { type: "user_joined", payload: toRoomUser(client) };
      for (const other of clients.keys()) if (other !== client) other.sendBroadcast(joined);
    },

    /**
     * user_left goes out only when this was the user's last connection in the room. If the
     * user still has another tab here, only the cursor of the closed one is hidden.
     */
    removeClient(client: RoomClient) {
      if (!clients.delete(client)) return;
      if (hasUser(client.userId)) {
        sendToOtherUsers(client, { type: "cursor_left", payload: { userId: client.userId } });
        return;
      }
      const left: ServerMessage = { type: "user_left", payload: { userId: client.userId } };
      for (const other of clients.keys()) other.sendBroadcast(left);
    },

    /**
     * A cursor (role already irrelevant: viewers may point too). Never stored and never
     * marks the room dirty. Out-of-range coordinates are dropped silently. `laser`: the
     * sender's laser pointer is down (PRD COL-11); relayed as `laser: true`, else left out.
     */
    broadcastCursor(client: RoomClient, x: number, y: number, laser = false) {
      if (!clients.has(client) || !isCursorInRange(x, y)) return;
      const payload = { userId: client.userId, x, y, ...(laser ? { laser: true } : {}) };
      sendToOtherUsers(client, { type: "cursor_update", payload });
    },

    /** The sender's pointer left the canvas: the others hide its cursor. */
    cursorLeft(client: RoomClient) {
      if (!clients.has(client)) return;
      sendToOtherUsers(client, { type: "cursor_left", payload: { userId: client.userId } });
    },

    /**
     * The owner changed `userId`'s role (LLD 6.4, 6.8): every connection of that user takes
     * the new role, so its next elements_update is checked against it, and gets role_changed.
     * Only EDITOR and VIEWER can be given; an OWNER is never changed; an unchanged role and a
     * user not in the room are no-ops. Returns how many connections changed.
     */
    changeRole(userId: string, role: Role): number {
      if (role === "OWNER" || removedUsers.has(userId)) return 0;
      const message: ServerMessage = { type: "role_changed", payload: { role } };
      if (!serverMessageSchema.safeParse(message).success) return 0;
      let changed = 0;
      for (const client of clients.keys()) {
        if (client.userId !== userId || client.role === "OWNER" || client.role === role) continue;
        try {
          client.setRole(role);
          client.send(message);
          changed++;
        } catch (error) {
          log.warn({ err: errorForLog(error) }, "Role change for a connection failed");
        }
      }
      if (changed > 0) log.info({ userId, role, connections: changed }, "Role changed");
      return changed;
    },

    /**
     * The user was removed from the canvas (or left): each of their connections gets
     * error REMOVED, then is closed with 4403. Their sockets' close events leave the room,
     * so the others see user_left. Never for an OWNER (the HTTP rules never remove one).
     * Returns how many connections were closed.
     */
    removeUser(userId: string): number {
      removedUsers.add(userId);
      let closed = 0;
      for (const client of [...clients.keys()]) {
        if (client.userId !== userId || client.role === "OWNER") continue;
        try {
          client.send({
            type: "error",
            payload: { code: "REMOVED", message: "You no longer have access to this canvas." },
          });
          client.close(WS_CLOSE.FORBIDDEN, "Removed from the canvas.");
          closed++;
        } catch (error) {
          log.warn({ err: errorForLog(error) }, "Closing a removed member failed");
        }
      }
      if (closed > 0) log.info({ userId, connections: closed }, "Member removed");
      return closed;
    },

    users: roomUsers,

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
    hasFlushTimer: () => scheduler.hasTimer(),
    dispose: () => scheduler.dispose(),
  };
}
