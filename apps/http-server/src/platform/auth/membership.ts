import type { PrismaClient } from "@repo/db";
import type { MembershipLookup } from "./require-role.js";

/** The caller's CanvasMember role, or null for a non-member (also for a missing canvas). */
export function createFindRole(prisma: PrismaClient): MembershipLookup {
  return async (canvasId, userId) => {
    const member = await prisma.canvasMember.findUnique({
      where: { canvasId_userId: { canvasId, userId } },
      select: { role: true },
    });
    return member?.role ?? null;
  };
}
