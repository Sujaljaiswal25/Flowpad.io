import type { Role } from "@repo/common";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createJwt } from "../../../../src/platform/auth/jwt.js";
import { buildTestApp, testRouter, TEST_JWT_SECRET } from "../../../fixtures/test-app.js";
import { createRequireAuth } from "../../../../src/platform/auth/require-auth.js";
import {
  createRequireRole,
  type MembershipLookup,
} from "../../../../src/platform/auth/require-role.js";

const jwt = createJwt(TEST_JWT_SECRET);
const CANVAS_ID = "cmb1x2y3z0000abcd1234efgh";

/** A fake lookup: `roles[canvasId]` is the caller's role, missing means not a member. */
function fakeLookup(roles: Record<string, Role>) {
  return vi.fn<MembershipLookup>(async (canvasId) => roles[canvasId] ?? null);
}

function app(lookup: MembershipLookup, minRole: Role) {
  const requireRole = createRequireRole(lookup);
  const routes = testRouter(
    "get",
    "/canvases/:id",
    createRequireAuth(jwt, false),
    requireRole(minRole),
    (req, res) => {
      res.json({ membership: req.membership });
    },
  );
  return buildTestApp({ routes });
}

async function call(lookup: MembershipLookup, minRole: Role, id = CANVAS_ID) {
  const token = await jwt.signSession("user-1");
  return request(app(lookup, minRole))
    .get(`/api/v1/test/canvases/${id}`)
    .set("Cookie", `token=${token}`);
}

describe("requireRole", () => {
  it("lets a member with a high enough role through and sets req.membership", async () => {
    const lookup = fakeLookup({ [CANVAS_ID]: "EDITOR" });
    const res = await call(lookup, "VIEWER");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ membership: { canvasId: CANVAS_ID, role: "EDITOR" } });
    expect(lookup).toHaveBeenCalledWith(CANVAS_ID, "user-1");
  });

  it("follows OWNER > EDITOR > VIEWER", async () => {
    const cases: [Role, Role, number][] = [
      ["OWNER", "OWNER", 200],
      ["OWNER", "VIEWER", 200],
      ["EDITOR", "EDITOR", 200],
      ["EDITOR", "OWNER", 403],
      ["VIEWER", "VIEWER", 200],
      ["VIEWER", "EDITOR", 403],
      ["VIEWER", "OWNER", 403],
    ];
    for (const [role, minRole, status] of cases) {
      const res = await call(fakeLookup({ [CANVAS_ID]: role }), minRole);
      expect(res.status, `${role} on a ${minRole} route`).toBe(status);
    }
  });

  it("answers a too-low role with FORBIDDEN", async () => {
    const res = await call(fakeLookup({ [CANVAS_ID]: "VIEWER" }), "OWNER");
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("answers a non-member with NOT_FOUND, never FORBIDDEN, even on an OWNER route", async () => {
    const res = await call(fakeLookup({}), "OWNER");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: "NOT_FOUND", message: "Canvas not found." } });
  });

  it("answers a malformed id like a missing canvas, without a lookup", async () => {
    const lookup = fakeLookup({});
    const nonMember = await call(lookup, "VIEWER");
    for (const id of ["not-a-cuid", "x", "c".repeat(200), "CMB1X2Y3Z0000ABCD1234EFGH"]) {
      const res = await call(lookup, "VIEWER", id);
      expect(res.status, id).toBe(404);
      expect(res.body).toEqual(nonMember.body);
    }
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
