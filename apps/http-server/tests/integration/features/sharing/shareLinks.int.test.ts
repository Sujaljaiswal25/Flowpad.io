import type { Role } from "@repo/common";
import type { PrismaClient } from "@repo/db";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createUserRateLimiter } from "../../../../src/platform/http/rate-limit.js";
import { createShareLinkService } from "../../../../src/features/sharing/shareLinkService.js";
import { buildIntegrationApp, integrationPrisma } from "../../../fixtures/integration/context.js";
import { WEB_ORIGIN } from "../../../fixtures/test-app.js";

// Share links and joining (task 4.3) against the real test database.

const { app, logLines } = buildIntegrationApp();
/** Every token any test saw: none may appear in the logs (checked last). */
const seenTokens: string[] = [];

type SignedIn = { agent: request.Agent; userId: string; cookie: string };

async function signedIn(email: string): Promise<SignedIn> {
  const agent = request.agent(app);
  const res = await agent
    .post("/api/v1/auth/signup")
    .send({ name: "Ada", email, password: "password-123" });
  expect(res.status).toBe(201);
  const setCookie = ([] as string[]).concat(res.headers["set-cookie"] ?? []);
  const cookie = setCookie.map((value) => value.split(";")[0]).join("; ");
  return { agent, userId: (res.body.user as { id: string }).id, cookie };
}

async function createCanvas(agent: request.Agent): Promise<string> {
  const res = await agent.post("/api/v1/canvases").send({ title: "Shared" });
  expect(res.status).toBe(201);
  return (res.body.canvas as { id: string }).id;
}

type Link = { id: string; token: string; url: string; role: Role; expiresAt: string | null };

const linksPath = (canvasId: string) => `/api/v1/canvases/${canvasId}/share-links`;
const joinPath = (token: string) => `/api/v1/share/${token}/join`;

async function createLink(agent: request.Agent, canvasId: string, body: object): Promise<Link> {
  const res = await agent.post(linksPath(canvasId)).send(body);
  expect([200, 201]).toContain(res.status);
  const link = res.body as Link;
  seenTokens.push(link.token);
  return link;
}

const roleOf = async (canvasId: string, userId: string) =>
  (
    await integrationPrisma.canvasMember.findUnique({
      where: { canvasId_userId: { canvasId, userId } },
    })
  )?.role ?? null;

describe("share link routes (integration)", () => {
  it("creates one link per role and returns the existing one again (idempotent)", async () => {
    const owner = await signedIn("sl-create@x.co");
    const id = await createCanvas(owner.agent);

    const first = await owner.agent.post(linksPath(id)).send({ role: "VIEWER" });
    expect(first.status).toBe(201);
    expect(first.headers["cache-control"]).toBe("no-store");
    const link = first.body as Link;
    seenTokens.push(link.token);
    expect(link).toEqual({
      id: expect.any(String),
      token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      url: `${WEB_ORIGIN}/join/${link.token}`,
      role: "VIEWER",
      expiresAt: null,
    });

    const again = await owner.agent
      .post(linksPath(id))
      .send({ role: "VIEWER", expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect(again.status).toBe(200);
    expect(again.body).toEqual(link);

    const editor = await createLink(owner.agent, id, { role: "EDITOR" });
    expect(editor.token).not.toBe(link.token);

    const list = await owner.agent.get(linksPath(id));
    expect(list.status).toBe(200);
    expect(list.headers["cache-control"]).toBe("no-store");
    expect((list.body.links as Link[]).map((l) => l.role).sort()).toEqual(["EDITOR", "VIEWER"]);
  });

  it("never stores more than 2 links per canvas (one per role), even with resets", async () => {
    const owner = await signedIn("sl-limit@x.co");
    const id = await createCanvas(owner.agent);
    for (let i = 0; i < 3; i++) {
      for (const role of ["VIEWER", "EDITOR"]) {
        await createLink(owner.agent, id, { role });
        await createLink(owner.agent, id, { role, reset: true });
      }
    }
    // Concurrent first creates of the same role end with ONE link, the same for both.
    const other = await createCanvas(owner.agent);
    const racing = await Promise.all(
      [1, 2, 3].map(() => owner.agent.post(linksPath(other)).send({ role: "EDITOR" })),
    );
    expect(new Set(racing.map((res) => res.body.token as string)).size).toBe(1);
    seenTokens.push(racing[0]!.body.token as string);

    expect(await integrationPrisma.shareLink.count({ where: { canvasId: id } })).toBe(2);
    expect(await integrationPrisma.shareLink.count({ where: { canvasId: other } })).toBe(1);
    // The database itself refuses a second link for a role (the unique index).
    await expect(
      integrationPrisma.shareLink.create({
        data: { canvasId: id, role: "VIEWER", token: "x".repeat(43) },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("reset replaces the token atomically: same row, old token dead, new one works", async () => {
    const owner = await signedIn("sl-reset@x.co");
    const guest = await signedIn("sl-reset-guest@x.co");
    const id = await createCanvas(owner.agent);
    const old = await createLink(owner.agent, id, { role: "EDITOR" });
    const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();

    const res = await owner.agent
      .post(linksPath(id))
      .send({ role: "EDITOR", reset: true, expiresAt });
    expect(res.status).toBe(201);
    const fresh = res.body as Link;
    seenTokens.push(fresh.token);
    expect(fresh.id).toBe(old.id);
    expect(fresh.token).not.toBe(old.token);
    expect(fresh.expiresAt).toBe(expiresAt);

    expect((await guest.agent.post(joinPath(old.token))).status).toBe(410);
    const joined = await guest.agent.post(joinPath(fresh.token));
    expect(joined.status).toBe(200);
    expect(joined.body).toEqual({ canvasId: id, role: "EDITOR" });
  });

  it("replaces an expired link on create (no reset needed)", async () => {
    const owner = await signedIn("sl-expired-create@x.co");
    const id = await createCanvas(owner.agent);
    const old = await createLink(owner.agent, id, { role: "VIEWER" });
    await integrationPrisma.shareLink.update({
      where: { id: old.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const res = await owner.agent.post(linksPath(id)).send({ role: "VIEWER" });
    expect(res.status).toBe(201);
    seenTokens.push(res.body.token as string);
    expect(res.body.token).not.toBe(old.token);
    expect(res.body.expiresAt).toBeNull();
  });

  it("rejects an expiry in the past or over 365 days with 400", async () => {
    const owner = await signedIn("sl-expiry-400@x.co");
    const id = await createCanvas(owner.agent);
    for (const expiresAt of [
      new Date(Date.now() - 1000).toISOString(),
      new Date(Date.now() + 366 * 86_400_000).toISOString(),
      "next week",
    ]) {
      const res = await owner.agent.post(linksPath(id)).send({ role: "VIEWER", expiresAt });
      expect(res.status).toBe(400);
      expect(res.body.error.details.issues[0].path).toBe("expiresAt");
    }
    for (const role of ["OWNER", "ADMIN", undefined]) {
      expect((await owner.agent.post(linksPath(id)).send({ role })).status).toBe(400);
    }
    expect(await integrationPrisma.shareLink.count({ where: { canvasId: id } })).toBe(0);
  });

  it("is OWNER only: editor and viewer get 403, a non-member and a bad id 404", async () => {
    const owner = await signedIn("sl-perm-owner@x.co");
    const editor = await signedIn("sl-perm-editor@x.co");
    const viewer = await signedIn("sl-perm-viewer@x.co");
    const stranger = await signedIn("sl-perm-stranger@x.co");
    const id = await createCanvas(owner.agent);
    const link = await createLink(owner.agent, id, { role: "VIEWER" });
    await integrationPrisma.canvasMember.createMany({
      data: [
        { canvasId: id, userId: editor.userId, role: "EDITOR" },
        { canvasId: id, userId: viewer.userId, role: "VIEWER" },
      ],
    });

    const calls = (agent: request.Agent, canvasId: string) => [
      agent.get(linksPath(canvasId)),
      agent.post(linksPath(canvasId)).send({ role: "EDITOR" }),
      agent.post(linksPath(canvasId)).send({ role: "VIEWER", reset: true }),
      agent.delete(`${linksPath(canvasId)}/${link.id}`),
    ];
    for (const member of [editor, viewer]) {
      for (const res of await Promise.all(calls(member.agent, id))) {
        expect(res.status).toBe(403);
        expect(res.text).not.toContain(link.token);
      }
    }
    const missing = await stranger.agent.get(linksPath("c000000000000000000000000"));
    for (const canvasId of [id, "not-a-cuid"]) {
      for (const res of await Promise.all(calls(stranger.agent, canvasId))) {
        expect(res.status).toBe(404);
        expect(res.body).toEqual(missing.body);
      }
    }
    expect((await request(app).get(linksPath(id))).status).toBe(401);

    const stored = await integrationPrisma.shareLink.findMany({ where: { canvasId: id } });
    expect(stored.map((row) => row.token)).toEqual([link.token]);
  });

  it("revokes: new joins get 410, people who already joined keep access", async () => {
    const owner = await signedIn("sl-revoke-owner@x.co");
    const early = await signedIn("sl-revoke-early@x.co");
    const late = await signedIn("sl-revoke-late@x.co");
    const id = await createCanvas(owner.agent);
    const link = await createLink(owner.agent, id, { role: "EDITOR" });
    expect((await early.agent.post(joinPath(link.token))).status).toBe(200);

    const res = await owner.agent.delete(`${linksPath(id)}/${link.id}`);
    expect(res.status).toBe(204);
    expect((await owner.agent.get(linksPath(id))).body.links).toEqual([]);
    expect((await late.agent.post(joinPath(link.token))).status).toBe(410);
    expect(await roleOf(id, early.userId)).toBe("EDITOR");
    expect(await roleOf(id, late.userId)).toBeNull();
  });

  it("answers an unknown, malformed or other canvas's link id with 404", async () => {
    const owner = await signedIn("sl-revoke-404@x.co");
    const mine = await createCanvas(owner.agent);
    const other = await createCanvas(owner.agent);
    const otherLink = await createLink(owner.agent, other, { role: "VIEWER" });
    for (const linkId of ["c000000000000000000000000", "nope", "x".repeat(300), otherLink.id]) {
      const res = await owner.agent.delete(`${linksPath(mine)}/${linkId}`);
      expect(res.status, linkId).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    }
    expect(await integrationPrisma.shareLink.count({ where: { id: otherLink.id } })).toBe(1);
  });

  it("limits creating or resetting links per user", async () => {
    const limited = buildIntegrationApp({
      shareLinkRateLimiter: createUserRateLimiter({ limit: 2 }),
    }).app;
    const owner = await signedIn("sl-user-limit@x.co");
    const id = await createCanvas(owner.agent);
    const post = (body: object) =>
      request(limited).post(linksPath(id)).set("Cookie", owner.cookie).send(body);
    seenTokens.push((await post({ role: "VIEWER" })).body.token as string);
    seenTokens.push((await post({ role: "VIEWER", reset: true })).body.token as string);
    const res = await post({ role: "EDITOR" });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("RATE_LIMITED");
    // Listing is not limited.
    expect((await request(limited).get(linksPath(id)).set("Cookie", owner.cookie)).status).toBe(
      200,
    );
  });
});

describe("POST /share/:token/join (integration)", () => {
  it("creates a membership, rejoining keeps one row, and the canvas is listed", async () => {
    const owner = await signedIn("join-new-owner@x.co");
    const guest = await signedIn("join-new-guest@x.co");
    const id = await createCanvas(owner.agent);
    const link = await createLink(owner.agent, id, { role: "VIEWER" });

    const res = await guest.agent.post(joinPath(link.token));
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toEqual({ canvasId: id, role: "VIEWER" });
    expect((await guest.agent.post(joinPath(link.token))).body).toEqual(res.body);
    expect(
      await integrationPrisma.canvasMember.count({ where: { canvasId: id, userId: guest.userId } }),
    ).toBe(1);

    const list = await guest.agent.get("/api/v1/canvases");
    expect(list.body.canvases).toEqual([expect.objectContaining({ id, role: "VIEWER" })]);
  });

  it("upgrades through the editor link and never downgrades through the viewer link", async () => {
    const owner = await signedIn("join-up-owner@x.co");
    const guest = await signedIn("join-up-guest@x.co");
    const id = await createCanvas(owner.agent);
    const viewer = await createLink(owner.agent, id, { role: "VIEWER" });
    const editor = await createLink(owner.agent, id, { role: "EDITOR" });

    expect((await guest.agent.post(joinPath(viewer.token))).body.role).toBe("VIEWER");
    expect((await guest.agent.post(joinPath(editor.token))).body.role).toBe("EDITOR");
    expect((await guest.agent.post(joinPath(viewer.token))).body.role).toBe("EDITOR");
    expect(await roleOf(id, guest.userId)).toBe("EDITOR");
  });

  it("an owner joining their own links stays OWNER", async () => {
    const owner = await signedIn("join-owner-self@x.co");
    const id = await createCanvas(owner.agent);
    for (const role of ["EDITOR", "VIEWER"]) {
      const link = await createLink(owner.agent, id, { role });
      const res = await owner.agent.post(joinPath(link.token));
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ canvasId: id, role: "OWNER" });
    }
    expect(await roleOf(id, owner.userId)).toBe("OWNER");
  });

  it("gives unknown, malformed, revoked and expired tokens the identical 410", async () => {
    const owner = await signedIn("join-invalid-owner@x.co");
    const guest = await signedIn("join-invalid-guest@x.co");
    const id = await createCanvas(owner.agent);
    const revoked = await createLink(owner.agent, id, { role: "VIEWER" });
    await owner.agent.delete(`${linksPath(id)}/${revoked.id}`);
    const expired = await createLink(owner.agent, id, { role: "EDITOR" });
    await integrationPrisma.shareLink.update({
      where: { id: expired.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const tokens = [
      "A".repeat(43),
      "short",
      "A".repeat(44),
      "%E2%9C%93".repeat(5),
      "a+b%2Fc=",
      revoked.token,
      expired.token,
    ];
    const responses = [];
    for (const token of tokens) responses.push(await guest.agent.post(joinPath(token)));
    for (const res of responses) {
      expect(res.status).toBe(410);
      expect(res.body).toEqual(responses[0]!.body);
      expect(res.headers["cache-control"]).toBe("no-store");
    }
    expect(responses[0]!.body.error.code).toBe("INVALID_LINK");
    expect(await roleOf(id, guest.userId)).toBeNull();
  });

  it("checks expiresAt against the server clock: now and 1 s ago are dead, 1 s ahead works", async () => {
    const NOW = new Date("2031-01-01T00:00:00.000Z");
    const pinned = buildIntegrationApp({ now: () => NOW }).app;
    const owner = await signedIn("join-clock-owner@x.co");
    const id = await createCanvas(owner.agent);
    const link = await createLink(owner.agent, id, { role: "VIEWER" });

    const cases: [number, number][] = [
      [0, 410],
      [-1000, 410],
      [1000, 200],
    ];
    for (const [offset, status] of cases) {
      const guest = await signedIn(`join-clock-${offset}@x.co`);
      await integrationPrisma.shareLink.update({
        where: { id: link.id },
        data: { expiresAt: new Date(NOW.getTime() + offset) },
      });
      const res = await request(pinned).post(joinPath(link.token)).set("Cookie", guest.cookie);
      expect(res.status, `offset ${offset}`).toBe(status);
    }
  });

  it("needs a session: 401 before the token is looked at, nothing written", async () => {
    const owner = await signedIn("join-anon-owner@x.co");
    const id = await createCanvas(owner.agent);
    const link = await createLink(owner.agent, id, { role: "EDITOR" });
    const before = await integrationPrisma.canvasMember.count();
    for (const token of [link.token, "A".repeat(43), "bad"]) {
      const res = await request(app).post(joinPath(token));
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("UNAUTHENTICATED");
    }
    expect(await integrationPrisma.canvasMember.count()).toBe(before);
  });

  it("never logs a token or a share link response", () => {
    expect(seenTokens.length).toBeGreaterThan(10);
    const log = logLines.join("\n");
    expect(log).toContain("/api/v1/share/[REDACTED]");
    for (const token of seenTokens) expect(log).not.toContain(token);
    expect(log).not.toContain(`${WEB_ORIGIN}/join/`);
  });
});

describe("join races (service, integration)", () => {
  /** Runs `hook` right after the first `shareLink.findUnique`, as if another request ran then. */
  function racingPrisma(hook: () => Promise<unknown>): PrismaClient {
    let fired = false;
    const shareLink = new Proxy(integrationPrisma.shareLink, {
      get(target, property, receiver) {
        if (property !== "findUnique") return Reflect.get(target, property, receiver) as unknown;
        return async (args: Parameters<typeof target.findUnique>[0]) => {
          const row = await target.findUnique(args);
          if (!fired) {
            fired = true;
            await hook();
          }
          return row;
        };
      },
    });
    return new Proxy(integrationPrisma, {
      get(target, property, receiver) {
        if (property === "shareLink") return shareLink;
        return Reflect.get(target, property, receiver) as unknown;
      },
    });
  }

  const serviceFor = (prisma: PrismaClient) =>
    createShareLinkService(prisma, { webOrigin: WEB_ORIGIN, now: () => new Date() });

  it("turns a canvas deleted during the join into INVALID_LINK, not a 500", async () => {
    const owner = await signedIn("race-deleted-owner@x.co");
    const guest = await signedIn("race-deleted-guest@x.co");
    const id = await createCanvas(owner.agent);
    const link = await createLink(owner.agent, id, { role: "EDITOR" });
    const service = serviceFor(
      racingPrisma(() => integrationPrisma.canvas.delete({ where: { id } })),
    );
    await expect(service.join(link.token, guest.userId)).rejects.toMatchObject({
      code: "INVALID_LINK",
      status: 410,
    });
  });

  it("a concurrent join of the same user upgrades only, never downgrades", async () => {
    const owner = await signedIn("race-join-owner@x.co");
    const guest = await signedIn("race-join-guest@x.co");
    const id = await createCanvas(owner.agent);
    const viewer = await createLink(owner.agent, id, { role: "VIEWER" });
    const editor = await createLink(owner.agent, id, { role: "EDITOR" });

    // The other tab joins as EDITOR between our lookup and our insert (P2002 path).
    const asEditor = () =>
      integrationPrisma.canvasMember.create({
        data: { canvasId: id, userId: guest.userId, role: "EDITOR" },
      });
    const viaViewer = await serviceFor(racingPrisma(asEditor)).join(viewer.token, guest.userId);
    expect(viaViewer).toEqual({ canvasId: id, role: "EDITOR" });

    // And the other way round: a VIEWER row appears, our EDITOR join upgrades it.
    await integrationPrisma.canvasMember.delete({
      where: { canvasId_userId: { canvasId: id, userId: guest.userId } },
    });
    const asViewer = () =>
      integrationPrisma.canvasMember.create({
        data: { canvasId: id, userId: guest.userId, role: "VIEWER" },
      });
    const viaEditor = await serviceFor(racingPrisma(asViewer)).join(editor.token, guest.userId);
    expect(viaEditor).toEqual({ canvasId: id, role: "EDITOR" });
    expect(await roleOf(id, guest.userId)).toBe("EDITOR");
  });
});
