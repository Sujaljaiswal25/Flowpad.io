import type { CanvasElement, Role, ServerMessage } from "@repo/common";
import { vi } from "vitest";
import type { RoomClient } from "../../src/rooms/room.js";
import type { Membership, RoomStore, SaveOutcome } from "../../src/store/types.js";

/** An in-memory RoomStore. `canvases` maps canvas id -> stored elements. */
export function createFakeStore() {
  const canvases = new Map<string, unknown[]>();
  const members = new Map<string, Membership>();
  const store = {
    canvases,
    members,
    load: vi.fn(async (canvasId: string) => canvases.get(canvasId) ?? null),
    /** The `at` of every successful save. */
    savedAt: [] as Date[],
    save: vi.fn(
      async (canvasId: string, elements: CanvasElement[], at: Date): Promise<SaveOutcome> => {
        if (!canvases.has(canvasId)) return "missing";
        store.savedAt.push(at);
        canvases.set(canvasId, structuredClone(elements));
        return "saved";
      },
    ),
    getMembership: vi.fn(
      async (userId: string, canvasId: string) => members.get(`${canvasId}:${userId}`) ?? null,
    ),
    addMember(canvasId: string, userId: string, role: Role, name = userId) {
      members.set(`${canvasId}:${userId}`, { role, name });
    },
  } satisfies RoomStore & Record<string, unknown>;
  return store;
}

export type FakeStore = ReturnType<typeof createFakeStore>;

/** A RoomClient that records what it was sent. */
export function createFakeClient(userId: string, role: Role = "EDITOR") {
  const sent: ServerMessage[] = [];
  const client = {
    userId,
    name: userId,
    color: "#000000",
    role: role as Role,
    sent,
    setRole: vi.fn((next: Role) => {
      client.role = next;
    }),
    closed: undefined as { code: number; reason: string } | undefined,
    send: vi.fn((message: ServerMessage) => {
      sent.push(message);
    }),
    sendBroadcast: vi.fn((message: ServerMessage) => {
      sent.push(message);
    }),
    close: vi.fn((code: number, reason: string) => {
      client.closed = { code, reason };
    }),
    ofType<T extends ServerMessage["type"]>(type: T) {
      return sent.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
    },
  } satisfies RoomClient & Record<string, unknown>;
  return client;
}

export type FakeClient = ReturnType<typeof createFakeClient>;
