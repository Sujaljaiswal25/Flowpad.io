import {
  checkRemoval,
  checkRoleChange,
  isUserId,
  type Member,
  type MemberRole,
  type Role,
} from "@repo/common";
import type { PrismaClient } from "@repo/db";
import { AppError } from "../../platform/app-error.js";
import { createFindRole } from "../../platform/auth/membership.js";
import { prismaErrorCode } from "../../platform/prisma-error.js";
import type { WsNotifier } from "../../platform/ws-notifier.js";

/** Never the email: only what the members list shows. */
const MEMBER_SELECT = {
  userId: true,
  role: true,
  user: { select: { name: true, avatar: true } },
} as const;

type MemberRow = {
  userId: string;
  role: Member["role"];
  user: { name: string; avatar: string | null };
};

const toMember = (row: MemberRow): Member => ({
  userId: row.userId,
  name: row.user.name,
  avatar: row.user.avatar,
  role: row.role,
});

const memberNotFound = () => new AppError("NOT_FOUND", 404, "Member not found.");

type MembersServiceDeps = {
  /** Told after each committed change (fire-and-forget: it never fails or slows a request). */
  wsNotifier: WsNotifier;
};

type ChangeRole = { canvasId: string; actorRole: Role; targetUserId: unknown; role: MemberRole };

type RemoveMember = { canvasId: string; actorId: string; actorRole: Role; targetUserId: unknown };

/** Canvas members (LLD 5.3, task 4.5). The rules are in `common` (members.ts). */
export function createMembersService(prisma: PrismaClient, { wsNotifier }: MembersServiceDeps) {
  const findRole = createFindRole(prisma);

  /** The target member's id and role; 404 for a malformed id or a non-member. */
  async function target(canvasId: string, userId: unknown) {
    if (!isUserId(userId)) throw memberNotFound();
    const role = await findRole(canvasId, userId);
    if (!role) throw memberNotFound();
    return { userId, role };
  }

  async function get(canvasId: string, userId: string): Promise<Member | null> {
    const row = await prisma.canvasMember.findUnique({
      where: { canvasId_userId: { canvasId, userId } },
      select: MEMBER_SELECT,
    });
    return row ? toMember(row) : null;
  }

  /**
   * One UPDATE that also matches only non-owners, so an OWNER row is never changed even if
   * it changed after the check. Null: no such (non-owner) member any more.
   */
  async function setRole(canvasId: string, userId: string, role: MemberRole) {
    try {
      const row = await prisma.canvasMember.update({
        where: { canvasId_userId: { canvasId, userId }, role: { not: "OWNER" } },
        data: { role },
        select: MEMBER_SELECT,
      });
      return toMember(row);
    } catch (error) {
      if (prismaErrorCode(error) === "P2025") return null;
      throw error;
    }
  }

  /** One DELETE that never matches the OWNER. False: nothing was removed. */
  async function deleteMember(canvasId: string, userId: string): Promise<boolean> {
    const { count } = await prisma.canvasMember.deleteMany({
      where: { canvasId, userId, role: { not: "OWNER" } },
    });
    return count > 0;
  }

  return {
    /** In join order (the owner joined first). */
    async list(canvasId: string): Promise<Member[]> {
      const rows = await prisma.canvasMember.findMany({
        where: { canvasId },
        orderBy: [{ joinedAt: "asc" }, { userId: "asc" }],
        select: MEMBER_SELECT,
      });
      return rows.map(toMember);
    },

    /**
     * 404 for an unknown target, 403 when the rules refuse, the member unchanged (and no
     * notify) for the same role; otherwise the WS server is told after the commit.
     */
    async changeRole({ canvasId, actorRole, targetUserId, role }: ChangeRole): Promise<Member> {
      const member = await target(canvasId, targetUserId);
      const check = checkRoleChange({ actorRole, targetRole: member.role });
      if (!check.ok) throw new AppError("FORBIDDEN", check.status, check.message);
      if (member.role === role) {
        const current = await get(canvasId, member.userId);
        if (!current) throw memberNotFound();
        return current;
      }
      const updated = await setRole(canvasId, member.userId, role);
      if (!updated) throw memberNotFound();
      void wsNotifier.membersChanged({ canvasId, userId: member.userId, role });
      return updated;
    },

    /** The OWNER removes anyone else; any other member only themselves (leave). */
    async remove({ canvasId, actorId, actorRole, targetUserId }: RemoveMember): Promise<void> {
      const member = await target(canvasId, targetUserId);
      const check = checkRemoval({
        actorId,
        actorRole,
        targetId: member.userId,
        targetRole: member.role,
      });
      if (!check.ok) throw new AppError("FORBIDDEN", check.status, check.message);
      if (!(await deleteMember(canvasId, member.userId))) throw memberNotFound();
      // Also for a member who left: their other tabs close with 4403.
      void wsNotifier.membersChanged({ canvasId, userId: member.userId, removed: true });
    },
  };
}

export type MembersService = ReturnType<typeof createMembersService>;
