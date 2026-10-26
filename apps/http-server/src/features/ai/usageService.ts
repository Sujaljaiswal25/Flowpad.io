import { AI_MESSAGES, type AiUsageResponse } from "@repo/common";
import type { PrismaClient } from "@repo/db";
import type { Logger } from "pino";
import { AppError } from "../../platform/app-error.js";
import { prismaErrorCode } from "../../platform/prisma-error.js";
import { unauthenticated } from "../../platform/auth/require-auth.js";

/** The UTC calendar day of `at` as YYYY-MM-DD (never the server's local day). */
export function utcDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** The next 00:00 UTC after `at` (exactly midnight counts as the start of a new day). */
export function nextUtcMidnight(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() + 1));
}

/** A `@db.Date` value for the Prisma API: midnight UTC of the day. */
const dateColumn = (day: string) => new Date(`${day}T00:00:00.000Z`);

/** A reserved slot. `date` is the UTC day it was taken from: refund that day, not today. */
export type Reservation = AiUsageResponse & { date: string };

type UsageServiceOptions = {
  /** AI_DAILY_LIMIT from config. */
  limit: number;
  /** The server clock, injected so the UTC day boundary is testable to the second. */
  now: () => Date;
  logger: Logger;
};

/**
 * A foreign key violation: P2003 from the Prisma API, or P2010 from a raw query, where the
 * pg driver adapter puts the PostgreSQL code (23503) under `meta.driverAdapterError.cause`.
 */
function isForeignKeyError(error: unknown): boolean {
  const code = prismaErrorCode(error);
  if (code === "P2003") return true;
  if (code !== "P2010") return false;
  const { meta } = error as {
    meta?: { driverAdapterError?: { cause?: { originalCode?: unknown } } };
  };
  return meta?.driverAdapterError?.cause?.originalCode === "23503";
}

/** The AI daily prompt counter, one row per user and UTC day (LLD 4, 5.5 step 2). */
export function createUsageService(
  prisma: PrismaClient,
  { limit, now, logger }: UsageServiceOptions,
) {
  const usageAt = (used: number, at: Date): AiUsageResponse => ({
    used,
    limit,
    resetsAt: nextUtcMidnight(at).toISOString(),
  });

  return {
    /**
     * Takes one slot of today's limit. The increment and the limit check run in ONE
     * transaction: over the limit, the AppError thrown inside it rolls the increment back,
     * and the row lock makes concurrent reserves wait, so two can never both take the last
     * slot. The day goes to SQL as a 'YYYY-MM-DD' string, so the server's time zone never
     * matters.
     */
    async reserve(userId: string): Promise<Reservation> {
      const at = now();
      const date = utcDay(at);
      try {
        const used = await prisma.$transaction(async (tx) => {
          const [row] = await tx.$queryRaw<{ count: number }[]>`
            INSERT INTO "UsageCounter" ("userId", "date", "aiPromptCount")
            VALUES (${userId}, ${date}::date, 1)
            ON CONFLICT ("userId", "date")
            DO UPDATE SET "aiPromptCount" = "UsageCounter"."aiPromptCount" + 1
            RETURNING "aiPromptCount" AS count`;
          const count = row?.count ?? 0;
          if (count > limit) {
            throw new AppError(
              "DAILY_LIMIT_REACHED",
              429,
              AI_MESSAGES.dailyLimit,
              usageAt(count - 1, at),
            );
          }
          return count;
        });
        return { date, ...usageAt(used, at) };
      } catch (error) {
        if (!isForeignKeyError(error)) throw error;
        // The session outlived its user (account deleted). Name and code only: Prisma
        // messages quote the query.
        const { name } = error as Error;
        logger.warn({ err: { type: name, code: prismaErrorCode(error) } }, "AI usage: user gone");
        throw unauthenticated();
      }
    },

    /**
     * Gives back one slot of the day it was reserved on (`Reservation.date`), so a request
     * that crosses midnight UTC refunds the right row. Never goes below 0.
     */
    async refund(userId: string, date: string): Promise<void> {
      await prisma.usageCounter.updateMany({
        where: { userId, date: dateColumn(date), aiPromptCount: { gt: 0 } },
        data: { aiPromptCount: { decrement: 1 } },
      });
    },

    async getUsage(userId: string): Promise<AiUsageResponse> {
      const at = now();
      const row = await prisma.usageCounter.findUnique({
        where: { userId_date: { userId, date: dateColumn(utcDay(at)) } },
        select: { aiPromptCount: true },
      });
      return usageAt(row?.aiPromptCount ?? 0, at);
    },
  };
}

export type UsageService = ReturnType<typeof createUsageService>;
