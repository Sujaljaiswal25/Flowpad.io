import type { Role } from "@repo/common";
import type { PrismaClient } from "@repo/db";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createJwt } from "../../../../src/platform/auth/jwt.js";
import type { WsNotifier } from "../../../../src/platform/ws-notifier.js";
import { buildTestApp, TEST_JWT_SECRET } from "../../../fixtures/test-app.js";

// The member branches the integration tests cannot reach: rows that vanish between the
// target check and the write (races), and a WS notifier that never settles.

const jwt = createJwt(TEST_JWT_SECRET);
const CANVAS_ID = "cmb1x2y3z0000abcd1234efgh";
const OWNER_ID = "cowner0000000000000000000";
const EDITOR_ID = "ceditor000000000000000000";

type Fake = {
  /** The member row's re-read (no-op PATCH) finds nothing. */
  goneOnReread?: boolean;
  /** The conditional UPDATE matches no row (P2025). */
  goneOnUpdate?: boolean;
  /** The conditional DELETE matches no row. */
  goneOnDelete?: boolean;
};

const knownError = (code: string) =>
  Object.assign(new Error("x"), { name: "PrismaClientKnownRequestError", code });

/** A canvas with an OWNER and an EDITOR; `events` records the writes in order. */
function fakePrisma(fake: Fake, events: string[]) {
  const roles: Record<string, Role> = { [OWNER_ID]: "OWNER", [EDITOR_ID]: "EDITOR" };
  const row = (userId: string, role: Role) => ({
    userId,
    role,
    user: { name: "Eddie", avatar: null },
  });
  const canvasMember = {
    findUnique: async ({
      where,
      select,
    }: {
      where: { canvasId_userId: { userId: string } };
      select: { user?: unknown };
    }) => {
      const role = roles[where.canvasId_userId.userId];
      if (!role) return null;
      if (!select.user) return { role };
      return fake.goneOnReread ? null : row(where.canvasId_userId.userId, role);
    },
    update: async ({
      where,
      data,
    }: {
      where: { canvasId_userId: { userId: string } };
      data: { role: Role };
    }) => {
      events.push("update");
      if (fake.goneOnUpdate) throw knownError("P2025");
      return row(where.canvasId_userId.userId, data.role);
    },
    deleteMany: async () => {
      events.push("delete");
      return { count: fake.goneOnDelete ? 0 : 1 };
    },
  };
  return { canvasMember } as unknown as PrismaClient;
}

function setup(fake: Fake = {}, membersChanged?: WsNotifier["membersChanged"]) {
  const events: string[] = [];
  const notify = vi.fn<WsNotifier["membersChanged"]>(
    membersChanged ??
      (async () => {
        events.push("notify");
      }),
  );
  const app = buildTestApp({
    prisma: fakePrisma(fake, events),
    wsNotifier: { membersChanged: notify, canvasDeleted: async () => undefined },
  });
  return { app, events, notify };
}

const path = `/api/v1/canvases/${CANVAS_ID}/members/${EDITOR_ID}`;
const asOwner = async () => `token=${await jwt.signSession(OWNER_ID)}`;

describe("PATCH /canvases/:id/members/:userId (races, notifier)", () => {
  it("is 404 without a notify when the member is gone at the UPDATE", async () => {
    const { app, events, notify } = setup({ goneOnUpdate: true });
    const res = await request(app)
      .patch(path)
      .set("Cookie", await asOwner())
      .send({ role: "VIEWER" });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(events).toEqual(["update"]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("is 404 without a write or notify when an unchanged member is gone at the re-read", async () => {
    const { app, events, notify } = setup({ goneOnReread: true });
    const res = await request(app)
      .patch(path)
      .set("Cookie", await asOwner())
      .send({ role: "EDITOR" });
    expect(res.status).toBe(404);
    expect(events).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("notifies after the UPDATE and does not wait for the notifier", async () => {
    const { app, events, notify } = setup({}, () => {
      events.push("notify");
      return new Promise(() => undefined); // Never settles.
    });
    const res = await request(app)
      .patch(path)
      .set("Cookie", await asOwner())
      .send({ role: "VIEWER" });
    expect(res.status).toBe(200);
    expect(res.body.member.role).toBe("VIEWER");
    expect(events).toEqual(["update", "notify"]);
    expect(notify).toHaveBeenCalledWith({ canvasId: CANVAS_ID, userId: EDITOR_ID, role: "VIEWER" });
  });
});

describe("DELETE /canvases/:id/members/:userId (races, notifier)", () => {
  it("is 404 without a notify when the DELETE removes nothing", async () => {
    const { app, events, notify } = setup({ goneOnDelete: true });
    const res = await request(app)
      .delete(path)
      .set("Cookie", await asOwner());
    expect(res.status).toBe(404);
    expect(events).toEqual(["delete"]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("notifies after the DELETE and does not wait for the notifier", async () => {
    const { app, events, notify } = setup({}, () => {
      events.push("notify");
      return new Promise(() => undefined); // Never settles.
    });
    const res = await request(app)
      .delete(path)
      .set("Cookie", await asOwner());
    expect(res.status).toBe(204);
    expect(events).toEqual(["delete", "notify"]);
    expect(notify).toHaveBeenCalledWith({ canvasId: CANVAS_ID, userId: EDITOR_ID, removed: true });
  });
});
