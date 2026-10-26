import type { Member, MemberRole } from "@repo/common";
import type { PrismaClient } from "@repo/db";
import { prismaErrorCode } from "../../platform/prisma-error.js";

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

/** Canvas members (LLD 5.3, task 4.5). The rules are in `common` (members.ts). */
export function createMembersService(prisma: PrismaClient) {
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

    async get(canvasId: string, userId: string): Promise<Member | null> {
      const row = await prisma.canvasMember.findUnique({
        where: { canvasId_userId: { canvasId, userId } },
        select: MEMBER_SELECT,
      });
      return row ? toMember(row) : null;
    },

    /**
     * One UPDATE that also matches only non-owners, so an OWNER row is never changed even if
     * it changed after the route's check. Null: no such (non-owner) member any more.
     */
    async setRole(canvasId: string, userId: string, role: MemberRole): Promise<Member | null> {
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
    },

    /** One DELETE that never matches the OWNER. False: nothing was removed. */
    async remove(canvasId: string, userId: string): Promise<boolean> {
      const { count } = await prisma.canvasMember.deleteMany({
        where: { canvasId, userId, role: { not: "OWNER" } },
      });
      return count > 0;
    },
  };
}

export type MembersService = ReturnType<typeof createMembersService>;
