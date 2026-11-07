import { WS_MAX_ROOM_USERS } from "@repo/common";
import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { systemClock } from "../../../src/clock.js";
import { createFakeClient, createFakeStore, type FakeClient } from "../../fixtures/fakes.js";
import { createRoom } from "../../../src/rooms/room.js";

const CANVAS = "cmb1x2y3z0000abcd1234efgh";
const logger = pino({ level: "silent" });

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-10-18T12:00:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

function room() {
  const store = createFakeStore();
  store.canvases.set(CANVAS, []);
  return createRoom({
    canvasId: CANVAS,
    elements: [],
    store,
    clock: systemClock,
    logger,
    onMissing: () => undefined,
  });
}

const user = (client: FakeClient) => ({
  userId: client.userId,
  name: client.name,
  color: client.color,
});

const usersIn = (client: FakeClient) => client.ofType("room_state").at(-1)?.payload.users;

describe("room presence: room_state.users", () => {
  it("lists everyone online, the joining user included, in join order", () => {
    const r = room();
    const alice = createFakeClient("alice");
    const bob = createFakeClient("bob");
    r.addClient(alice);
    r.addClient(bob);
    expect(usersIn(alice)).toEqual([user(alice)]);
    expect(usersIn(bob)).toEqual([user(alice), user(bob)]);
  });

  it("lists a user with two connections (two tabs) once", () => {
    const r = room();
    const tab1 = createFakeClient("alice");
    const tab2 = createFakeClient("alice");
    const bob = createFakeClient("bob");
    r.addClient(tab1);
    r.addClient(tab2);
    r.addClient(bob);
    expect(usersIn(tab2)).toEqual([user(tab1)]);
    expect(usersIn(bob)).toEqual([user(tab1), user(bob)]);
    expect(r.users()).toEqual([user(tab1), user(bob)]);
  });

  it(`sends at most ${WS_MAX_ROOM_USERS} users (the earliest joined)`, () => {
    const r = room();
    const clients = Array.from({ length: WS_MAX_ROOM_USERS + 5 }, (_, i) =>
      createFakeClient(`u${i}`),
    );
    for (const client of clients) r.addClient(client);
    const users = usersIn(clients.at(-1)!);
    expect(users).toHaveLength(WS_MAX_ROOM_USERS);
    expect(users?.[0]?.userId).toBe("u0");
  });
});

describe("room presence: user_joined", () => {
  it("goes to the others (not the joiner) on a user's first connection", () => {
    const r = room();
    const alice = createFakeClient("alice");
    const bob = createFakeClient("bob");
    r.addClient(alice);
    r.addClient(bob);
    expect(alice.ofType("user_joined").map((m) => m.payload)).toEqual([user(bob)]);
    expect(bob.ofType("user_joined")).toEqual([]);
    expect(alice.sendBroadcast).toHaveBeenCalledWith({ type: "user_joined", payload: user(bob) });
  });

  it("is not sent for a second connection of the same user", () => {
    const r = room();
    const bob = createFakeClient("bob");
    const tab1 = createFakeClient("alice");
    const tab2 = createFakeClient("alice");
    r.addClient(bob);
    r.addClient(tab1);
    r.addClient(tab2);
    expect(bob.ofType("user_joined")).toHaveLength(1);
    expect(tab1.ofType("user_joined")).toEqual([]);
  });
});

describe("room presence: user_left", () => {
  it("is not sent when one of two connections leaves, and the user stays listed", () => {
    const r = room();
    const bob = createFakeClient("bob");
    const tab1 = createFakeClient("alice");
    const tab2 = createFakeClient("alice");
    for (const client of [bob, tab1, tab2]) r.addClient(client);
    r.removeClient(tab1);
    expect(bob.ofType("user_left")).toEqual([]);
    expect(r.users()).toEqual([user(bob), user(tab2)]);

    const carol = createFakeClient("carol");
    r.addClient(carol);
    expect(usersIn(carol)).toEqual([user(bob), user(tab2), user(carol)]);
  });

  it("is sent to the others when the user's last connection leaves", () => {
    const r = room();
    const bob = createFakeClient("bob");
    const tab1 = createFakeClient("alice");
    const tab2 = createFakeClient("alice");
    for (const client of [bob, tab1, tab2]) r.addClient(client);
    r.removeClient(tab1);
    r.removeClient(tab2);
    expect(bob.ofType("user_left").map((m) => m.payload)).toEqual([{ userId: "alice" }]);
    expect(r.users()).toEqual([user(bob)]);
  });

  it("is sent once, and never for a client that was not in the room", () => {
    const r = room();
    const bob = createFakeClient("bob");
    const alice = createFakeClient("alice");
    r.addClient(bob);
    r.addClient(alice);
    r.removeClient(alice);
    r.removeClient(alice);
    r.removeClient(createFakeClient("stranger"));
    expect(bob.ofType("user_left")).toHaveLength(1);
  });

  it("lets a user who left come back with a new user_joined", () => {
    const r = room();
    const bob = createFakeClient("bob");
    r.addClient(bob);
    r.addClient(createFakeClient("alice"));
    r.removeClient(r.clientList()[1]!);
    r.addClient(createFakeClient("alice"));
    expect(bob.ofType("user_joined")).toHaveLength(2);
    expect(bob.ofType("user_left")).toHaveLength(1);
  });
});
