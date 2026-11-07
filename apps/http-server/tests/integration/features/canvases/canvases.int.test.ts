import type { Role } from "@repo/common";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createJwt } from "../../../../src/platform/auth/jwt.js";
import { buildIntegrationApp, integrationPrisma } from "../../../fixtures/integration/context.js";
import { TEST_JWT_SECRET } from "../../../fixtures/test-app.js";

// Against the real test database (pnpm test:integration). Each test uses its own emails.

const { app } = buildIntegrationApp();

/** Signs up a new user and returns an agent that carries their session cookie. */
async function signedIn(email: string) {
  const agent = request.agent(app);
  const res = await agent
    .post("/api/v1/auth/signup")
    .send({ name: "Ada", email, password: "password-123" });
  expect(res.status).toBe(201);
  return { agent, userId: (res.body.user as { id: string }).id };
}

async function createCanvas(agent: request.Agent, title?: string): Promise<string> {
  const res = await agent.post("/api/v1/canvases").send(title === undefined ? {} : { title });
  expect(res.status).toBe(201);
  return (res.body.canvas as { id: string }).id;
}

/** Inserts a membership row directly, as a share link join will in phase 4. */
const addMember = (canvasId: string, userId: string, role: Role) =>
  integrationPrisma.canvasMember.create({ data: { canvasId, userId, role } });

describe("canvas routes (integration)", () => {
  it("creates the canvas and its OWNER membership together", async () => {
    const { agent, userId } = await signedIn("create@x.co");
    const res = await agent.post("/api/v1/canvases").send({ title: "  Plan  " });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      canvas: {
        id: expect.any(String),
        title: "Plan",
        thumbnail: null,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      },
    });

    const id = res.body.canvas.id as string;
    const members = await integrationPrisma.canvasMember.findMany({ where: { canvasId: id } });
    expect(members).toEqual([expect.objectContaining({ userId, role: "OWNER" })]);
    const stored = await integrationPrisma.canvas.findUniqueOrThrow({ where: { id } });
    expect(stored.ownerId).toBe(userId);

    const untitled = await agent.post("/api/v1/canvases").send({});
    expect(untitled.body.canvas.title).toBe("Untitled");
  });

  it("writes nothing when the session's user no longer exists", async () => {
    const { userId } = await signedIn("ghost@x.co");
    const token = await createJwt(TEST_JWT_SECRET).signSession(userId);
    await integrationPrisma.user.delete({ where: { id: userId } });
    const before = await integrationPrisma.canvas.count();
    const res = await request(app)
      .post("/api/v1/canvases")
      .set("Cookie", `token=${token}`)
      .send({ title: "Orphan" });
    expect(res.status).toBe(401);
    expect(await integrationPrisma.canvas.count()).toBe(before);
    expect(await integrationPrisma.canvasMember.count({ where: { userId } })).toBe(0);
  });

  it("lists only my canvases, newest first, with role and never elements", async () => {
    const me = await signedIn("list-me@x.co");
    const other = await signedIn("list-other@x.co");
    const first = await createCanvas(me.agent, "First");
    const second = await createCanvas(me.agent, "Second");
    const shared = await createCanvas(other.agent, "Shared with me");
    const hidden = await createCanvas(other.agent, "Not mine");
    await addMember(shared, me.userId, "VIEWER");
    await integrationPrisma.canvas.update({
      where: { id: second },
      data: { elements: [{ id: "el-1", secret: "do-not-list" }] },
    });

    const res = await me.agent.get("/api/v1/canvases");
    expect(res.status).toBe(200);
    const ids = (res.body.canvases as { id: string }[]).map((canvas) => canvas.id);
    // The elements write above made `second` the newest; `shared` comes after it.
    expect(ids).toEqual([second, shared, first]);
    expect(ids).not.toContain(hidden);
    expect(res.body.canvases[1]).toEqual({
      id: shared,
      title: "Shared with me",
      thumbnail: null,
      role: "VIEWER",
      updatedAt: expect.any(String),
    });
    for (const canvas of res.body.canvases as object[]) {
      expect(Object.keys(canvas).sort()).toEqual(["id", "role", "thumbnail", "title", "updatedAt"]);
    }
    expect(res.text).not.toContain("do-not-list");
  });

  it("gets a canvas with elements and the caller's role", async () => {
    const owner = await signedIn("get-owner@x.co");
    const viewer = await signedIn("get-viewer@x.co");
    const id = await createCanvas(owner.agent, "Board");
    await addMember(id, viewer.userId, "VIEWER");

    const res = await viewer.agent.get(`/api/v1/canvases/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.role).toBe("VIEWER");
    expect(res.body.canvas).toMatchObject({ id, title: "Board", elements: [] });
    expect((await owner.agent.get(`/api/v1/canvases/${id}`)).body.role).toBe("OWNER");
  });

  it("answers a non-member with 404 on GET, PATCH and DELETE (never 403)", async () => {
    const owner = await signedIn("nm-owner@x.co");
    const stranger = await signedIn("nm-stranger@x.co");
    const id = await createCanvas(owner.agent, "Private");
    const missing = await stranger.agent.get("/api/v1/canvases/c000000000000000000000000");

    const responses = [
      await stranger.agent.get(`/api/v1/canvases/${id}`),
      await stranger.agent.patch(`/api/v1/canvases/${id}`).send({ title: "Mine now" }),
      await stranger.agent.patch(`/api/v1/canvases/${id}`).send({ title: "" }),
      await stranger.agent.delete(`/api/v1/canvases/${id}`),
    ];
    for (const res of responses) {
      expect(res.status).toBe(404);
      expect(res.body).toEqual(missing.body);
    }
    expect(missing.body.error.code).toBe("NOT_FOUND");
    const stored = await integrationPrisma.canvas.findUniqueOrThrow({ where: { id } });
    expect(stored.title).toBe("Private");
  });

  it("answers a malformed id with the same 404 on all three routes", async () => {
    const { agent } = await signedIn("malformed@x.co");
    const missing = await agent.get("/api/v1/canvases/c000000000000000000000000");
    for (const id of ["not-a-cuid", "x", "c".repeat(300), "%E2%9C%93", "1;DROP"]) {
      const responses = [
        await agent.get(`/api/v1/canvases/${id}`),
        await agent.patch(`/api/v1/canvases/${id}`).send({ title: "T" }),
        await agent.delete(`/api/v1/canvases/${id}`),
      ];
      for (const res of responses) {
        expect(res.status, id).toBe(404);
        expect(res.body).toEqual(missing.body);
      }
    }
  });

  it("forbids a VIEWER from PATCH and DELETE with 403", async () => {
    const owner = await signedIn("viewer-owner@x.co");
    const viewer = await signedIn("viewer-viewer@x.co");
    const id = await createCanvas(owner.agent, "Read only");
    await addMember(id, viewer.userId, "VIEWER");

    const patch = await viewer.agent.patch(`/api/v1/canvases/${id}`).send({ title: "Hacked" });
    const del = await viewer.agent.delete(`/api/v1/canvases/${id}`);
    for (const res of [patch, del]) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("FORBIDDEN");
    }
    const stored = await integrationPrisma.canvas.findUniqueOrThrow({ where: { id } });
    expect(stored.title).toBe("Read only");
  });

  it("renames for the owner and rejects invalid titles with 400 without echoing them", async () => {
    const { agent } = await signedIn("rename@x.co");
    const id = await createCanvas(agent, "Old");

    const ok = await agent.patch(`/api/v1/canvases/${id}`).send({ title: " New " });
    expect(ok.status).toBe(200);
    expect(ok.body.canvas).toMatchObject({ id, title: "New" });
    expect(ok.body.canvas.elements).toBeUndefined();

    const tooLong = `marker-${"z".repeat(100)}`;
    for (const title of ["", "   ", tooLong]) {
      for (const res of [
        await agent.patch(`/api/v1/canvases/${id}`).send({ title }),
        await agent.post("/api/v1/canvases").send({ title }),
      ]) {
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("VALIDATION_ERROR");
        expect(res.body.error.details.issues[0].path).toBe("title");
        expect(res.text).not.toContain("marker-");
      }
    }
    const stored = await integrationPrisma.canvas.findUniqueOrThrow({ where: { id } });
    expect(stored.title).toBe("New");
  });

  it("hard deletes the canvas and cascades its members", async () => {
    const owner = await signedIn("delete-owner@x.co");
    const editor = await signedIn("delete-editor@x.co");
    const id = await createCanvas(owner.agent, "Doomed");
    await addMember(id, editor.userId, "EDITOR");

    const res = await owner.agent.delete(`/api/v1/canvases/${id}`);
    expect(res.status).toBe(204);
    expect(await integrationPrisma.canvas.findUnique({ where: { id } })).toBeNull();
    expect(await integrationPrisma.canvasMember.count({ where: { canvasId: id } })).toBe(0);
    expect((await owner.agent.get(`/api/v1/canvases/${id}`)).status).toBe(404);
    expect((await owner.agent.delete(`/api/v1/canvases/${id}`)).status).toBe(404);
  });

  it("requires a session", async () => {
    expect((await request(app).get("/api/v1/canvases")).status).toBe(401);
    expect((await request(app).post("/api/v1/canvases").send({})).status).toBe(401);
  });
});

const PNG_URL = `data:image/png;base64,${Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(30, 1),
]).toString("base64")}`;

const storedCanvas = (id: string) => integrationPrisma.canvas.findUniqueOrThrow({ where: { id } });

describe("thumbnail route (integration)", () => {
  it("sets and clears the thumbnail for an editor without changing updatedAt", async () => {
    const owner = await signedIn("thumb-owner@x.co");
    const editor = await signedIn("thumb-editor@x.co");
    const id = await createCanvas(owner.agent, "Pic");
    await addMember(id, editor.userId, "EDITOR");
    const before = await storedCanvas(id);
    // Later than the creation time, so a write that touched updatedAt would show.
    await new Promise((resolve) => setTimeout(resolve, 20));

    const put = await editor.agent
      .put(`/api/v1/canvases/${id}/thumbnail`)
      .send({ dataUrl: PNG_URL });
    expect(put.status).toBe(204);
    const after = await storedCanvas(id);
    expect(after.thumbnail).toBe(PNG_URL);
    expect(after.updatedAt).toEqual(before.updatedAt);

    const list = await owner.agent.get("/api/v1/canvases");
    expect(list.body.canvases[0].thumbnail).toBe(PNG_URL);

    const clear = await editor.agent
      .put(`/api/v1/canvases/${id}/thumbnail`)
      .send({ dataUrl: null });
    expect(clear.status).toBe(204);
    const cleared = await storedCanvas(id);
    expect(cleared.thumbnail).toBeNull();
    expect(cleared.updatedAt).toEqual(before.updatedAt);
  });

  it("a normal rename still updates updatedAt", async () => {
    const { agent } = await signedIn("thumb-rename@x.co");
    const id = await createCanvas(agent, "Old");
    const before = await storedCanvas(id);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await agent.patch(`/api/v1/canvases/${id}`).send({ title: "New" })).status).toBe(200);
    expect((await storedCanvas(id)).updatedAt.getTime()).toBeGreaterThan(
      before.updatedAt.getTime(),
    );
  });

  it("forbids viewers (403), hides from non-members (404), and 404s a malformed id", async () => {
    const owner = await signedIn("thumb-o2@x.co");
    const viewer = await signedIn("thumb-v2@x.co");
    const stranger = await signedIn("thumb-s2@x.co");
    const id = await createCanvas(owner.agent, "Private");
    await addMember(id, viewer.userId, "VIEWER");
    const body = { dataUrl: PNG_URL };
    expect((await viewer.agent.put(`/api/v1/canvases/${id}/thumbnail`).send(body)).status).toBe(
      403,
    );
    expect((await stranger.agent.put(`/api/v1/canvases/${id}/thumbnail`).send(body)).status).toBe(
      404,
    );
    const malformed = await owner.agent.put("/api/v1/canvases/not-a-cuid/thumbnail").send(body);
    expect(malformed.status).toBe(404);
    expect(malformed.body.error.code).toBe("NOT_FOUND");
    expect((await storedCanvas(id)).thumbnail).toBeNull();
  });

  it("rejects SVG, extra parameters, a bad signature and oversized data URLs with 400", async () => {
    const { agent } = await signedIn("thumb-bad@x.co");
    const id = await createCanvas(agent, "Bad");
    const payload = PNG_URL.slice("data:image/png;base64,".length);
    for (const dataUrl of [
      `data:image/svg+xml;base64,${payload}`,
      `data:image/png;charset=utf-8;base64,${payload}`,
      `data:image/jpeg;base64,${payload}`,
      `${PNG_URL}${"A".repeat(110 * 1024)}`,
      42,
    ]) {
      const res = await agent.put(`/api/v1/canvases/${id}/thumbnail`).send({ dataUrl });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
      expect(res.text).not.toContain(payload);
    }
    expect((await storedCanvas(id)).thumbnail).toBeNull();
  });

  it("limits each user to 10 thumbnail uploads per minute", async () => {
    const { agent } = await signedIn("thumb-rate@x.co");
    const id = await createCanvas(agent, "Busy");
    for (let i = 0; i < 10; i++) {
      expect(
        (await agent.put(`/api/v1/canvases/${id}/thumbnail`).send({ dataUrl: PNG_URL })).status,
      ).toBe(204);
    }
    const limited = await agent.put(`/api/v1/canvases/${id}/thumbnail`).send({ dataUrl: PNG_URL });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe("RATE_LIMITED");
    // Another user is not affected.
    const other = await signedIn("thumb-rate-2@x.co");
    const otherId = await createCanvas(other.agent, "Calm");
    expect(
      (await other.agent.put(`/api/v1/canvases/${otherId}/thumbnail`).send({ dataUrl: PNG_URL }))
        .status,
    ).toBe(204);
  });

  it("deleting the canvas removes its thumbnail with it (cascade)", async () => {
    const { agent } = await signedIn("thumb-del@x.co");
    const id = await createCanvas(agent, "Gone");
    await agent.put(`/api/v1/canvases/${id}/thumbnail`).send({ dataUrl: PNG_URL });
    expect((await agent.delete(`/api/v1/canvases/${id}`)).status).toBe(204);
    expect(await integrationPrisma.canvas.findUnique({ where: { id } })).toBeNull();
  });
});
