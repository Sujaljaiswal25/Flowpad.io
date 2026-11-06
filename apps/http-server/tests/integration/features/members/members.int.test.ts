import type { InternalMembersChanged, Role } from "@repo/common";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { WsNotifier } from "../../../../src/platform/ws-notifier.js";
import { buildIntegrationApp, integrationPrisma } from "../../../fixtures/integration/context.js";

// Members management (task 4.5) against the real test database, with a recording notifier.

type Call =
  | { kind: "membersChanged"; body: InternalMembersChanged; roleInDb: Role | null }
  | { kind: "canvasDeleted"; canvasId: string; canvasInDb: boolean };

const calls: Call[] = [];

const roleOf = async (canvasId: string, userId: string) =>
  (
    await integrationPrisma.canvasMember.findUnique({
      where: { canvasId_userId: { canvasId, userId } },
    })
  )?.role ?? null;

/** Records each call with what the database says AT CALL TIME (after the commit?). */
const recordingNotifier: WsNotifier = {
  async membersChanged(body) {
    calls.push({
      kind: "membersChanged",
      body,
      roleInDb: await roleOf(body.canvasId, body.userId),
    });
  },
  async canvasDeleted(canvasId) {
    const canvasInDb = (await integrationPrisma.canvas.count({ where: { id: canvasId } })) > 0;
    calls.push({ kind: "canvasDeleted", canvasId, canvasInDb });
  },
};

const { app } = buildIntegrationApp({ wsNotifier: recordingNotifier });

type SignedIn = { agent: request.Agent; userId: string };

let counter = 0;
async function signedIn(name: string): Promise<SignedIn> {
  const agent = request.agent(app);
  const email = `members-${Date.now()}-${++counter}@x.co`;
  const res = await agent
    .post("/api/v1/auth/signup")
    .send({ name, email, password: "password-123" });
  expect(res.status).toBe(201);
  return { agent, userId: (res.body.user as { id: string }).id };
}

/** An owner, an editor and a viewer on one new canvas (joined through share links). */
async function canvasWithMembers() {
  const owner = await signedIn("Olive");
  const editor = await signedIn("Eddie");
  const viewer = await signedIn("Vera");
  const created = await owner.agent.post("/api/v1/canvases").send({ title: "Team" });
  const canvasId = (created.body.canvas as { id: string }).id;
  for (const [member, role] of [
    [editor, "EDITOR"],
    [viewer, "VIEWER"],
  ] as const) {
    const link = await owner.agent.post(`/api/v1/canvases/${canvasId}/share-links`).send({ role });
    const join = await member.agent.post(`/api/v1/share/${link.body.token as string}/join`);
    expect(join.status).toBe(200);
  }
  calls.length = 0;
  return { owner, editor, viewer, canvasId };
}

const membersPath = (canvasId: string, userId?: string) =>
  `/api/v1/canvases/${canvasId}/members${userId ? `/${userId}` : ""}`;

/** The notifier is fire-and-forget: let it finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("GET /canvases/:id/members", () => {
  it("lists every member to any member, with exactly userId, name, avatar, role", async () => {
    const { owner, editor, viewer, canvasId } = await canvasWithMembers();
    for (const who of [owner, editor, viewer]) {
      const res = await who.agent.get(membersPath(canvasId));
      expect(res.status).toBe(200);
      const members = res.body.members as Record<string, unknown>[];
      expect(members.map((m) => m.role)).toEqual(["OWNER", "EDITOR", "VIEWER"]);
      for (const member of members) {
        expect(Object.keys(member).sort()).toEqual(["avatar", "name", "role", "userId"]);
      }
      expect(JSON.stringify(res.body)).not.toContain("@x.co");
    }
  });

  it("is 404 for a non-member", async () => {
    const { canvasId } = await canvasWithMembers();
    const stranger = await signedIn("Stan");
    expect((await stranger.agent.get(membersPath(canvasId))).status).toBe(404);
  });
});

describe("PATCH /canvases/:id/members/:userId", () => {
  it("the owner changes a role; the WS server is told AFTER the commit", async () => {
    const { owner, editor, canvasId } = await canvasWithMembers();
    const res = await owner.agent
      .patch(membersPath(canvasId, editor.userId))
      .send({ role: "VIEWER" });
    expect(res.status).toBe(200);
    expect(res.body.member).toEqual({
      userId: editor.userId,
      name: "Eddie",
      avatar: null,
      role: "VIEWER",
    });
    await settle();
    expect(calls).toEqual([
      {
        kind: "membersChanged",
        body: { canvasId, userId: editor.userId, role: "VIEWER" },
        roleInDb: "VIEWER",
      },
    ]);
  });

  it("an unchanged role returns 200 without notifying", async () => {
    const { owner, viewer, canvasId } = await canvasWithMembers();
    const res = await owner.agent
      .patch(membersPath(canvasId, viewer.userId))
      .send({ role: "VIEWER" });
    expect(res.status).toBe(200);
    expect(res.body.member.role).toBe("VIEWER");
    await settle();
    expect(calls).toEqual([]);
  });

  it("refuses: editor or viewer (403), the owner as target (403), role OWNER (400), non-member target (404)", async () => {
    const { owner, editor, viewer, canvasId } = await canvasWithMembers();
    const stranger = await signedIn("Stan");
    const cases: [request.Agent, string, object, number][] = [
      [editor.agent, viewer.userId, { role: "EDITOR" }, 403],
      [viewer.agent, viewer.userId, { role: "EDITOR" }, 403], // Not even their own role.
      [owner.agent, owner.userId, { role: "VIEWER" }, 403],
      [owner.agent, editor.userId, { role: "OWNER" }, 400],
      [owner.agent, stranger.userId, { role: "VIEWER" }, 404],
      [owner.agent, "not-a-cuid", { role: "VIEWER" }, 404],
      [stranger.agent, editor.userId, { role: "VIEWER" }, 404],
    ];
    for (const [agent, target, body, status] of cases) {
      expect((await agent.patch(membersPath(canvasId, target)).send(body)).status).toBe(status);
    }
    expect(await roleOf(canvasId, owner.userId)).toBe("OWNER");
    expect(await roleOf(canvasId, editor.userId)).toBe("EDITOR");
    expect(await roleOf(canvasId, viewer.userId)).toBe("VIEWER");
    await settle();
    expect(calls).toEqual([]);
  });
});

describe("DELETE /canvases/:id/members/:userId", () => {
  it("the owner removes a member: their next GET is 404 and the WS server is told", async () => {
    const { owner, editor, canvasId } = await canvasWithMembers();
    expect((await editor.agent.get(`/api/v1/canvases/${canvasId}`)).status).toBe(200);
    expect((await owner.agent.delete(membersPath(canvasId, editor.userId))).status).toBe(204);
    expect((await editor.agent.get(`/api/v1/canvases/${canvasId}`)).status).toBe(404);
    await settle();
    expect(calls).toEqual([
      {
        kind: "membersChanged",
        body: { canvasId, userId: editor.userId, removed: true },
        roleInDb: null,
      },
    ]);
  });

  it("table: who may remove whom", async () => {
    const cases: [string, "owner" | "editor" | "viewer", "owner" | "editor" | "viewer", number][] =
      [
        ["the owner cannot leave", "owner", "owner", 403],
        ["an editor cannot remove the owner", "editor", "owner", 403],
        ["an editor cannot remove a viewer", "editor", "viewer", 403],
        ["a viewer cannot remove an editor", "viewer", "editor", 403],
        ["a viewer may leave", "viewer", "viewer", 204],
        ["an editor may leave", "editor", "editor", 204],
      ];
    for (const [name, actor, target, status] of cases) {
      const ctx = await canvasWithMembers();
      const res = await ctx[actor].agent.delete(membersPath(ctx.canvasId, ctx[target].userId));
      expect([name, res.status]).toEqual([name, status]);
      const left = await roleOf(ctx.canvasId, ctx[target].userId);
      expect([name, left === null]).toEqual([name, status === 204]);
    }
  });

  it("a member who left gets 404 next, and an unknown target is 404", async () => {
    const { owner, viewer, canvasId } = await canvasWithMembers();
    expect((await viewer.agent.delete(membersPath(canvasId, viewer.userId))).status).toBe(204);
    expect((await viewer.agent.get(membersPath(canvasId))).status).toBe(404);
    expect((await owner.agent.delete(membersPath(canvasId, viewer.userId))).status).toBe(404);
    expect((await owner.agent.delete(membersPath(canvasId, "bad"))).status).toBe(404);
  });
});

describe("DELETE /canvases/:id", () => {
  it("tells the WS server after the canvas is gone", async () => {
    const { owner, canvasId } = await canvasWithMembers();
    expect((await owner.agent.delete(`/api/v1/canvases/${canvasId}`)).status).toBe(204);
    await settle();
    expect(calls).toEqual([{ kind: "canvasDeleted", canvasId, canvasInDb: false }]);
  });
});

describe("a failing WS server never fails the request", () => {
  it("still answers 204", async () => {
    const failing: WsNotifier = {
      membersChanged: () => new Promise(() => undefined), // Never settles.
      canvasDeleted: () => new Promise(() => undefined),
    };
    const other = buildIntegrationApp({ wsNotifier: failing }).app;
    const agent = request.agent(other);
    const signup = await agent
      .post("/api/v1/auth/signup")
      .send({ name: "Fay", email: `fail-${Date.now()}@x.co`, password: "password-123" });
    expect(signup.status).toBe(201);
    const created = await agent.post("/api/v1/canvases").send({ title: "Gone" });
    const res = await agent.delete(`/api/v1/canvases/${created.body.canvas.id as string}`);
    expect(res.status).toBe(204);
  });
});
