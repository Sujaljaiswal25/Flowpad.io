import {
  decideJoin,
  hasRole,
  isCanvasId,
  isLinkExpired,
  isShareToken,
  ROLES,
  type CreateShareLinkBody,
  type JoinShareResponse,
  type Role,
  type ShareLinkResponse,
  type ShareLinkRole,
} from "@repo/common";
import type { PrismaClient } from "@repo/db";
import { AppError } from "../../platform/app-error.js";
import { prismaErrorCode } from "../../platform/prisma-error.js";
import { generateShareToken } from "./share-token.js";
import { canvasNotFound } from "../../platform/auth/require-role.js";

/**
 * Unknown, revoked, malformed and expired links all get exactly this (LLD 5.4), so a
 * token cannot be probed for which case it is.
 */
export const invalidLink = () =>
  new AppError("INVALID_LINK", 410, "This invite link is invalid or has expired.");

const linkNotFound = () => new AppError("NOT_FOUND", 404, "Share link not found.");

type LinkRow = { id: string; token: string; role: Role; expiresAt: Date | null };

const LINK = { id: true, token: true, role: true, expiresAt: true } as const;

type ShareLinkServiceOptions = {
  /** WEB_ORIGIN, already normalized: links are `<webOrigin>/join/<token>`. */
  webOrigin: string;
  /** The server clock, injected so expiry is testable to the second. */
  now: () => Date;
  generateToken?: () => string;
};

/** Roles strictly below `role` (an upgrade to `role` may only touch these rows). */
const rolesBelow = (role: Role): Role[] => ROLES.filter((other) => !hasRole(other, role));

/**
 * Share links and joining (LLD 4, 5.3). Owner checks are requireRole's job.
 * TODO(hardening): prune expired links (a periodic delete of rows past expiresAt). They
 * already cannot be joined and are replaced on the next create, so this is only tidying.
 */
export function createShareLinkService(
  prisma: PrismaClient,
  { webOrigin, now, generateToken = generateShareToken }: ShareLinkServiceOptions,
) {
  const toResponse = (row: LinkRow): ShareLinkResponse => ({
    id: row.id,
    token: row.token,
    url: `${webOrigin}/join/${row.token}`,
    role: row.role as ShareLinkRole,
    expiresAt: row.expiresAt?.toISOString() ?? null,
  });

  /** Deleted between requireRole and the write: the canvas is gone. */
  const mapCanvasGone = (error: unknown): never => {
    if (prismaErrorCode(error) === "P2003") throw canvasNotFound();
    throw error;
  };

  /**
   * ONE statement (INSERT ... ON CONFLICT on the (canvasId, role) unique index): a new
   * token replaces the old one atomically, so a failure never leaves the role without a link.
   */
  const upsertFresh = (canvasId: string, role: ShareLinkRole, expiresAt: Date | null) =>
    prisma.shareLink
      .upsert({
        where: { canvasId_role: { canvasId, role } },
        create: { canvasId, role, token: generateToken(), expiresAt },
        update: { token: generateToken(), expiresAt, createdAt: now() },
        select: LINK,
      })
      .catch(mapCanvasGone);

  /** The member's role after a write, or INVALID_LINK if they or the canvas vanished. */
  async function roleAfterJoin(canvasId: string, userId: string): Promise<Role> {
    const member = await prisma.canvasMember.findUnique({
      where: { canvasId_userId: { canvasId, userId } },
      select: { role: true },
    });
    if (!member) throw invalidLink();
    return member.role;
  }

  /** Conditional, so it can never downgrade: only rows below the link's role change. */
  async function upgrade(canvasId: string, userId: string, role: Role): Promise<Role> {
    await prisma.canvasMember.updateMany({
      where: { canvasId, userId, role: { in: rolesBelow(role) } },
      data: { role },
    });
    return roleAfterJoin(canvasId, userId);
  }

  return {
    async list(canvasId: string): Promise<ShareLinkResponse[]> {
      const rows = await prisma.shareLink.findMany({
        where: { canvasId },
        orderBy: { role: "asc" },
        select: LINK,
      });
      return rows.map(toResponse);
    },

    /**
     * Returns the role's link unchanged if one is live (`created: false`). Otherwise, or
     * with `reset`, or if the stored link has expired, issues a new token in one statement.
     * Two concurrent first creates both end with the same link (P2002 reads the winner).
     */
    async createOrGet(
      canvasId: string,
      { role, expiresAt, reset }: CreateShareLinkBody,
    ): Promise<{ link: ShareLinkResponse; created: boolean }> {
      const expiry = expiresAt ? new Date(expiresAt) : null;
      if (!reset) {
        const existing = await prisma.shareLink.findUnique({
          where: { canvasId_role: { canvasId, role } },
          select: LINK,
        });
        if (existing && !isLinkExpired(existing.expiresAt, now())) {
          return { link: toResponse(existing), created: false };
        }
        if (!existing) {
          try {
            const row = await prisma.shareLink.create({
              data: { canvasId, role, token: generateToken(), expiresAt: expiry },
              select: LINK,
            });
            return { link: toResponse(row), created: true };
          } catch (error) {
            if (prismaErrorCode(error) !== "P2002") return mapCanvasGone(error);
            const winner = await prisma.shareLink.findUnique({
              where: { canvasId_role: { canvasId, role } },
              select: LINK,
            });
            if (winner) return { link: toResponse(winner), created: false };
          }
        }
      }
      return { link: toResponse(await upsertFresh(canvasId, role, expiry)), created: true };
    },

    /** Deletes the link: new joins stop, people who already joined keep access (LLD 4). */
    async revoke(canvasId: string, linkId: string): Promise<void> {
      // Link ids are cuids like canvas ids: a malformed one is a 404 without a query.
      if (!isCanvasId(linkId)) throw linkNotFound();
      const { count } = await prisma.shareLink.deleteMany({ where: { id: linkId, canvasId } });
      if (count === 0) throw linkNotFound();
    },

    async join(token: string, userId: string): Promise<JoinShareResponse> {
      if (!isShareToken(token)) throw invalidLink();
      const link = await prisma.shareLink.findUnique({
        where: { token },
        select: { canvasId: true, role: true, expiresAt: true },
      });
      const current = link
        ? await prisma.canvasMember.findUnique({
            where: { canvasId_userId: { canvasId: link.canvasId, userId } },
            select: { role: true },
          })
        : null;
      const decision = decideJoin(link, current?.role ?? null, now());
      if (decision.kind === "invalid" || !link) throw invalidLink();
      const { canvasId } = link;

      if (decision.kind === "keep") return { canvasId, role: decision.role };
      if (decision.kind === "upgrade") {
        return { canvasId, role: await upgrade(canvasId, userId, decision.role) };
      }
      try {
        await prisma.canvasMember.create({ data: { canvasId, userId, role: decision.role } });
        return { canvasId, role: decision.role };
      } catch (error) {
        const code = prismaErrorCode(error);
        // Joined concurrently (another tab, the other link): upgrade only, never downgrade.
        if (code === "P2002")
          return { canvasId, role: await upgrade(canvasId, userId, decision.role) };
        if (code !== "P2003") throw error;
        // A foreign key failed: the session's user was deleted, or the canvas was deleted
        // during the join (its links went with it). The latter is a dead link, not a 500.
        const userExists = (await prisma.user.count({ where: { id: userId } })) > 0;
        if (!userExists) throw new AppError("UNAUTHENTICATED", 401, "Please sign in.");
        throw invalidLink();
      }
    },
  };
}

export type ShareLinkService = ReturnType<typeof createShareLinkService>;
