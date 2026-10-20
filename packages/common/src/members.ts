import { z } from "zod";
import { roleSchema, type Role } from "./api-schemas.js";

// Canvas members (LLD 5.3, task 4.5): response and body schemas, the pure membership rules,
// and the internal HTTP server -> WS server notification bodies (LLD 6.8).

/** User ids are Prisma `cuid()` values, like canvas ids. */
const CUID_PATTERN = /^c[a-z0-9]{24}$/;

/** A malformed user id is answered like an unknown member (404). */
export function isUserId(value: unknown): value is string {
  return typeof value === "string" && CUID_PATTERN.test(value);
}

/** The roles an owner can give. Nobody is ever made OWNER. */
export const MEMBER_ROLES = ["EDITOR", "VIEWER"] as const;

export const memberRoleSchema = z.enum(MEMBER_ROLES);

export type MemberRole = z.infer<typeof memberRoleSchema>;

/** One member as the API returns it. Strict: never an email or anything else. */
export const memberSchema = z.strictObject({
  userId: z.string(),
  name: z.string(),
  avatar: z.string().nullable(),
  role: roleSchema,
});

export type Member = z.infer<typeof memberSchema>;

export const memberListResponseSchema = z.object({ members: z.array(memberSchema) });

export type MemberListResponse = z.infer<typeof memberListResponseSchema>;

export const memberResponseSchema = z.object({ member: memberSchema });

export type MemberResponse = z.infer<typeof memberResponseSchema>;

/** PATCH /canvases/:id/members/:userId. `OWNER` fails validation (400). */
export const changeMemberRoleBodySchema = z.object({ role: memberRoleSchema });

export type ChangeMemberRoleBody = z.infer<typeof changeMemberRoleBodySchema>;

export type MemberRuleResult = { ok: true } | { ok: false; status: 403; message: string };

const refuse = (message: string): MemberRuleResult => ({ ok: false, status: 403, message });

/** Only the OWNER changes roles, and the OWNER's own role never changes. */
export function checkRoleChange(input: { actorRole: Role; targetRole: Role }): MemberRuleResult {
  if (input.targetRole === "OWNER") return refuse("The owner's role cannot be changed.");
  if (input.actorRole !== "OWNER") return refuse("Only the owner can change roles.");
  return { ok: true };
}

/**
 * The OWNER removes anyone but themselves; any other member can remove only themselves
 * (leave). The OWNER cannot leave: they delete the canvas instead.
 */
export function checkRemoval(input: {
  actorId: string;
  actorRole: Role;
  targetId: string;
  targetRole: Role;
}): MemberRuleResult {
  if (input.actorId === input.targetId) {
    return input.actorRole === "OWNER"
      ? refuse("The owner cannot leave. Delete the canvas instead.")
      : { ok: true };
  }
  if (input.actorRole !== "OWNER") return refuse("Only the owner can remove members.");
  if (input.targetRole === "OWNER") return refuse("The owner cannot be removed.");
  return { ok: true };
}

// ---- Internal notifications (HTTP server -> WS server, LLD 6.8) ----

export const INTERNAL_SECRET_HEADER = "x-internal-secret";

export const INTERNAL_PATHS = {
  membersChanged: "/internal/members-changed",
  canvasDeleted: "/internal/canvas-deleted",
} as const;

/** The internal listener refuses bigger bodies (413). */
export const INTERNAL_MAX_BODY_BYTES = 4096;

const cuidSchema = z.string().regex(CUID_PATTERN);

/** A new role (EDITOR or VIEWER, never OWNER) or a removal; exactly one of them. */
export const internalMembersChangedSchema = z.union([
  z.strictObject({ canvasId: cuidSchema, userId: cuidSchema, role: memberRoleSchema }),
  z.strictObject({ canvasId: cuidSchema, userId: cuidSchema, removed: z.literal(true) }),
]);

export type InternalMembersChanged = z.infer<typeof internalMembersChangedSchema>;

export const internalCanvasDeletedSchema = z.strictObject({ canvasId: cuidSchema });

export type InternalCanvasDeleted = z.infer<typeof internalCanvasDeletedSchema>;
