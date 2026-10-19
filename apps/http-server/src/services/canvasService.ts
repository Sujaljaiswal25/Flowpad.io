import {
  CANVAS_LIST_LIMIT,
  type CanvasDetailResponse,
  type CanvasMeta,
  type CanvasSummary,
  type Role,
} from "@repo/common";
import type { PrismaClient } from "@repo/db";
import { AppError } from "../lib/app-error.js";
import { canvasNotFound } from "../middleware/require-role.js";

/** Never selects elements; only GET /canvases/:id adds them. */
const META = { id: true, title: true, thumbnail: true, createdAt: true, updatedAt: true } as const;

type MetaRow = {
  id: string;
  title: string;
  thumbnail: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const toMeta = (row: MetaRow): CanvasMeta => ({
  id: row.id,
  title: row.title,
  thumbnail: row.thumbnail,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/** The code of a Prisma known request error (P2003, P2025, ...), else null. */
function prismaErrorCode(error: unknown): string | null {
  if (!(error instanceof Error) || error.name !== "PrismaClientKnownRequestError") return null;
  const { code } = error as Error & { code?: unknown };
  return typeof code === "string" ? code : null;
}

/** Canvas data access for the canvas routes (LLD 5.3). Roles are checked by requireRole. */
export function createCanvasService(prisma: PrismaClient) {
  return {
    async findRole(canvasId: string, userId: string): Promise<Role | null> {
      const member = await prisma.canvasMember.findUnique({
        where: { canvasId_userId: { canvasId, userId } },
        select: { role: true },
      });
      return member?.role ?? null;
    },

    /** The Canvas and its OWNER CanvasMember in one nested write, so in one transaction. */
    async create(userId: string, title: string | undefined): Promise<CanvasMeta> {
      const row = await prisma.canvas
        .create({
          data: { title, ownerId: userId, members: { create: { userId, role: "OWNER" } } },
          select: META,
        })
        .catch((error: unknown) => {
          // The session is valid but the user was deleted: nothing was written.
          if (prismaErrorCode(error) === "P2003") {
            throw new AppError("UNAUTHENTICATED", 401, "Please sign in.");
          }
          throw error;
        });
      return toMeta(row);
    },

    /** The caller's canvases through CanvasMember, newest first, at most CANVAS_LIST_LIMIT. */
    async listForUser(userId: string): Promise<CanvasSummary[]> {
      const rows = await prisma.canvasMember.findMany({
        where: { userId },
        orderBy: [{ canvas: { updatedAt: "desc" } }, { canvasId: "asc" }],
        take: CANVAS_LIST_LIMIT,
        select: {
          role: true,
          canvas: { select: { id: true, title: true, thumbnail: true, updatedAt: true } },
        },
      });
      return rows.map(({ role, canvas }) => ({
        id: canvas.id,
        title: canvas.title,
        thumbnail: canvas.thumbnail,
        role,
        updatedAt: canvas.updatedAt.toISOString(),
      }));
    },

    async get(canvasId: string): Promise<CanvasDetailResponse["canvas"]> {
      const row = await prisma.canvas.findUnique({
        where: { id: canvasId },
        select: { ...META, elements: true },
      });
      if (!row) throw canvasNotFound();
      return { ...toMeta(row), elements: Array.isArray(row.elements) ? row.elements : [] };
    },

    async rename(canvasId: string, title: string): Promise<CanvasMeta> {
      const row = await prisma.canvas
        .update({ where: { id: canvasId }, data: { title }, select: META })
        .catch((error: unknown) => {
          // Deleted between requireRole and here.
          if (prismaErrorCode(error) === "P2025") throw canvasNotFound();
          throw error;
        });
      return toMeta(row);
    },

    /**
     * Sets or clears (null) the thumbnail WITHOUT touching updatedAt: Prisma's @updatedAt
     * would move the canvas to the top of the dashboard for a thumbnail. Parameterized SQL
     * (tagged template), never concatenated.
     */
    async setThumbnail(canvasId: string, dataUrl: string | null): Promise<void> {
      const count =
        await prisma.$executeRaw`UPDATE "Canvas" SET "thumbnail" = ${dataUrl} WHERE "id" = ${canvasId}`;
      if (count === 0) throw canvasNotFound();
    },

    /** Hard delete: members, share links and the thumbnail go with it (Prisma cascade). */
    async remove(canvasId: string): Promise<void> {
      const { count } = await prisma.canvas.deleteMany({ where: { id: canvasId } });
      if (count === 0) throw canvasNotFound();
    },
  };
}

export type CanvasService = ReturnType<typeof createCanvasService>;
