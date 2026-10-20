import { describe, expect, it } from "vitest";
import type { Role } from "./api-schemas.js";
import {
  changeMemberRoleBodySchema,
  checkRemoval,
  checkRoleChange,
  internalCanvasDeletedSchema,
  internalMembersChangedSchema,
  isUserId,
  memberSchema,
} from "./members.js";

const ME = "cmeaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "cotherbbbbbbbbbbbbbbbbbbb";
const CANVAS = "cmb1x2y3z0000abcd1234efgh";

describe("checkRoleChange", () => {
  it.each<[Role, Role, boolean]>([
    // actor, target, allowed
    ["OWNER", "EDITOR", true],
    ["OWNER", "VIEWER", true],
    ["OWNER", "OWNER", false], // The owner cannot be demoted (also not by themselves).
    ["EDITOR", "VIEWER", false],
    ["EDITOR", "EDITOR", false],
    ["VIEWER", "VIEWER", false], // Not even their own role.
    ["VIEWER", "EDITOR", false],
  ])("%s changing a %s: %s", (actorRole, targetRole, allowed) => {
    expect(checkRoleChange({ actorRole, targetRole }).ok).toBe(allowed);
  });

  it("refusals are 403 with a message", () => {
    expect(checkRoleChange({ actorRole: "OWNER", targetRole: "OWNER" })).toEqual({
      ok: false,
      status: 403,
      message: "The owner's role cannot be changed.",
    });
  });
});

describe("checkRemoval", () => {
  it.each<[string, Role, string, Role, boolean]>([
    // actor role, target, target role, allowed
    ["owner removes an editor", "OWNER", OTHER, "EDITOR", true],
    ["owner removes a viewer", "OWNER", OTHER, "VIEWER", true],
    ["owner leaves", "OWNER", ME, "OWNER", false],
    ["editor leaves", "EDITOR", ME, "EDITOR", true],
    ["viewer leaves", "VIEWER", ME, "VIEWER", true],
    ["editor removes another editor", "EDITOR", OTHER, "EDITOR", false],
    ["viewer removes the owner", "VIEWER", OTHER, "OWNER", false],
    ["editor removes the owner", "EDITOR", OTHER, "OWNER", false],
  ])("%s", (_name, actorRole, targetId, targetRole, allowed) => {
    expect(checkRemoval({ actorId: ME, actorRole, targetId, targetRole }).ok).toBe(allowed);
  });

  it("the owner is told to delete the canvas instead of leaving", () => {
    const result = checkRemoval({
      actorId: ME,
      actorRole: "OWNER",
      targetId: ME,
      targetRole: "OWNER",
    });
    expect(result).toEqual({
      ok: false,
      status: 403,
      message: "The owner cannot leave. Delete the canvas instead.",
    });
  });
});

describe("schemas", () => {
  it("a role change takes EDITOR or VIEWER only", () => {
    expect(changeMemberRoleBodySchema.safeParse({ role: "EDITOR" }).success).toBe(true);
    expect(changeMemberRoleBodySchema.safeParse({ role: "VIEWER" }).success).toBe(true);
    expect(changeMemberRoleBodySchema.safeParse({ role: "OWNER" }).success).toBe(false);
    expect(changeMemberRoleBodySchema.safeParse({ role: "ADMIN" }).success).toBe(false);
  });

  it("a member has exactly userId, name, avatar and role (never an email)", () => {
    const member = { userId: ME, name: "Ada", avatar: null, role: "EDITOR" };
    expect(memberSchema.parse(member)).toEqual(member);
    expect(memberSchema.safeParse({ ...member, email: "a@x.co" }).success).toBe(false);
  });

  it("isUserId accepts cuids only", () => {
    expect(isUserId(ME)).toBe(true);
    expect(isUserId("nope")).toBe(false);
    expect(isUserId(undefined)).toBe(false);
  });

  it("members-changed: a role (EDITOR or VIEWER) or removed, never both, never OWNER", () => {
    const ok = internalMembersChangedSchema.safeParse;
    expect(ok({ canvasId: CANVAS, userId: ME, role: "VIEWER" }).success).toBe(true);
    expect(ok({ canvasId: CANVAS, userId: ME, removed: true }).success).toBe(true);
    expect(ok({ canvasId: CANVAS, userId: ME, role: "OWNER" }).success).toBe(false);
    expect(ok({ canvasId: CANVAS, userId: ME, role: "VIEWER", removed: true }).success).toBe(false);
    expect(ok({ canvasId: CANVAS, userId: ME }).success).toBe(false);
    expect(ok({ canvasId: CANVAS, userId: ME, removed: false }).success).toBe(false);
    expect(ok({ canvasId: "x", userId: ME, removed: true }).success).toBe(false);
    expect(ok({ canvasId: CANVAS, userId: ME, removed: true, extra: 1 }).success).toBe(false);
  });

  it("canvas-deleted takes a canvas id only", () => {
    expect(internalCanvasDeletedSchema.safeParse({ canvasId: CANVAS }).success).toBe(true);
    expect(internalCanvasDeletedSchema.safeParse({ canvasId: "bad" }).success).toBe(false);
    expect(internalCanvasDeletedSchema.safeParse({ canvasId: CANVAS, x: 1 }).success).toBe(false);
  });
});
