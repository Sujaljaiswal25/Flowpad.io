import type { CanvasElement } from "@repo/common";
import type { Prisma, PrismaClient } from "@repo/db";
import type { RoomStore } from "./types.js";

/** The RoomStore on PostgreSQL (Prisma). */
export function createPrismaStore(prisma: PrismaClient): RoomStore {
  return {
    async load(canvasId) {
      const canvas = await prisma.canvas.findUnique({
        where: { id: canvasId },
        select: { elements: true },
      });
      if (!canvas) return null;
      return Array.isArray(canvas.elements) ? canvas.elements : [];
    },

    async save(canvasId, elements: CanvasElement[], at) {
      // updateMany: a deleted canvas is a count of 0, not an exception. updatedAt is set
      // explicitly (updateMany is not a place to rely on @updatedAt).
      const { count } = await prisma.canvas.updateMany({
        where: { id: canvasId },
        data: { elements: elements as unknown as Prisma.InputJsonValue, updatedAt: at },
      });
      return count === 0 ? "missing" : "saved";
    },

    async getMembership(userId, canvasId) {
      const member = await prisma.canvasMember.findUnique({
        where: { canvasId_userId: { canvasId, userId } },
        select: { role: true, user: { select: { name: true } } },
      });
      return member ? { role: member.role, name: member.user.name } : null;
    },
  };
}
