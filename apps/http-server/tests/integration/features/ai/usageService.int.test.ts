import { describe, expect, it } from "vitest";
import { AppError } from "../../../../src/platform/app-error.js";
import { integrationPrisma } from "../../../fixtures/integration/context.js";
import { captureLogger } from "../../../fixtures/test-app.js";
import { createUsageService } from "../../../../src/features/ai/usageService.js";

// The AI daily counter (task 5.3, LLD 4 and 5.5 step 2) against the real test database.

const LIMIT = 15;

/** A service with a fake clock that the test moves by hand. */
function setup(start = "2026-10-24T12:00:00.000Z", limit = LIMIT) {
  const clock = { now: new Date(start) };
  const { logger, lines } = captureLogger();
  const service = createUsageService(integrationPrisma, {
    limit,
    now: () => clock.now,
    logger,
  });
  return { service, clock, logLines: lines };
}

let userCount = 0;
async function newUser(): Promise<string> {
  userCount += 1;
  const user = await integrationPrisma.user.create({
    data: { name: "Ada", email: `usage-${userCount}@x.co`, passwordHash: "x" },
  });
  return user.id;
}

/** The stored count for one UTC day, or null when there is no row. */
async function countOn(userId: string, day: string): Promise<number | null> {
  const row = await integrationPrisma.usageCounter.findUnique({
    where: { userId_date: { userId, date: new Date(`${day}T00:00:00.000Z`) } },
  });
  return row?.aiPromptCount ?? null;
}

async function reserveTimes(
  service: ReturnType<typeof setup>["service"],
  userId: string,
  n: number,
) {
  for (let i = 0; i < n; i += 1) await service.reserve(userId);
}

describe("usageService.reserve (integration)", () => {
  it("lets the first 15 through; the 16th fails with the exact error and leaves 15", async () => {
    const { service } = setup();
    const userId = await newUser();

    for (let i = 1; i <= LIMIT; i += 1) {
      const reservation = await service.reserve(userId);
      expect(reservation).toEqual({
        date: "2026-10-24",
        used: i,
        limit: LIMIT,
        resetsAt: "2026-10-25T00:00:00.000Z",
      });
    }

    const error = await service.reserve(userId).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      code: "DAILY_LIMIT_REACHED",
      status: 429,
      message: "You have reached your daily limit.",
      details: { used: 15, limit: 15, resetsAt: "2026-10-25T00:00:00.000Z" },
    });
    expect(await countOn(userId, "2026-10-24")).toBe(15);

    // Still refused, and still 15, however often they try.
    await expect(service.reserve(userId)).rejects.toMatchObject({ code: "DAILY_LIMIT_REACHED" });
    expect(await countOn(userId, "2026-10-24")).toBe(15);
  });

  it("counts each user separately", async () => {
    const { service } = setup();
    const [a, b] = [await newUser(), await newUser()];
    await reserveTimes(service, a, LIMIT);
    expect((await service.reserve(b)).used).toBe(1);
  });

  it("lets exactly 15 of 20 concurrent reserves through and stores 15", async () => {
    const { service } = setup();
    const userId = await newUser();

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => service.reserve(userId)),
    );

    const passed = results.filter((r) => r.status === "fulfilled");
    const refused = results.filter((r) => r.status === "rejected");
    expect(passed).toHaveLength(15);
    expect(refused).toHaveLength(5);
    for (const r of refused) expect(r.reason).toMatchObject({ code: "DAILY_LIMIT_REACHED" });
    // Every slot 1..15 was handed out exactly once.
    const used = passed.map((r) => (r as PromiseFulfilledResult<{ used: number }>).value.used);
    expect(used.sort((x, y) => x - y)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
    expect(await countOn(userId, "2026-10-24")).toBe(15);
  });

  it("starts a new UTC day at 0 (23:59:59 is still today, 00:00:00 is the next day)", async () => {
    const { service, clock } = setup("2026-10-24T23:59:59.000Z");
    const userId = await newUser();
    await reserveTimes(service, userId, LIMIT);
    await expect(service.reserve(userId)).rejects.toMatchObject({ code: "DAILY_LIMIT_REACHED" });

    clock.now = new Date("2026-10-25T00:00:00.000Z");
    expect(await service.getUsage(userId)).toEqual({
      used: 0,
      limit: LIMIT,
      resetsAt: "2026-10-26T00:00:00.000Z",
    });
    expect(await service.reserve(userId)).toMatchObject({ date: "2026-10-25", used: 1 });
    expect(await countOn(userId, "2026-10-24")).toBe(15);
    expect(await countOn(userId, "2026-10-25")).toBe(1);
  });

  it("maps a deleted user (foreign key) to 401 UNAUTHENTICATED and logs name and code only", async () => {
    const { service, logLines } = setup();
    const userId = await newUser();
    await integrationPrisma.user.delete({ where: { id: userId } });

    const error = await service.reserve(userId).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "UNAUTHENTICATED", status: 401 });
    expect(await countOn(userId, "2026-10-24")).toBeNull();

    expect(logLines).toHaveLength(1);
    const line = JSON.parse(logLines[0] ?? "{}") as { err?: Record<string, unknown> };
    expect(line.err).toEqual({ type: "PrismaClientKnownRequestError", code: expect.any(String) });
    expect(logLines[0]).not.toContain(userId);
    expect(logLines[0]).not.toContain("UsageCounter");
  });
});

describe("usageService.refund (integration)", () => {
  it("frees a slot after the limit was reached", async () => {
    const { service } = setup();
    const userId = await newUser();
    await reserveTimes(service, userId, LIMIT);

    await service.refund(userId, "2026-10-24");
    expect(await countOn(userId, "2026-10-24")).toBe(14);
    expect((await service.reserve(userId)).used).toBe(15);
    await expect(service.reserve(userId)).rejects.toMatchObject({ code: "DAILY_LIMIT_REACHED" });
  });

  it("never goes below 0", async () => {
    const { service } = setup();
    const userId = await newUser();
    await service.reserve(userId);

    await service.refund(userId, "2026-10-24");
    await service.refund(userId, "2026-10-24");
    expect(await countOn(userId, "2026-10-24")).toBe(0);
    // A refund for a day with no row at all is a no-op, not an error.
    await service.refund(userId, "2026-10-20");
    expect(await countOn(userId, "2026-10-20")).toBeNull();
  });

  it("refunds the reserved day when the request crosses midnight UTC", async () => {
    const { service, clock } = setup("2026-10-24T23:59:59.000Z");
    const userId = await newUser();
    const reservation = await service.reserve(userId);
    expect(reservation.date).toBe("2026-10-24");

    // Another request on the new day, then the slow one fails and refunds.
    clock.now = new Date("2026-10-25T00:00:00.000Z");
    await service.reserve(userId);
    await service.refund(userId, reservation.date);

    expect(await countOn(userId, "2026-10-24")).toBe(0);
    expect(await countOn(userId, "2026-10-25")).toBe(1);
  });
});

describe("usageService.getUsage (integration)", () => {
  it("is 0 with no row, then the stored count, with the next 00:00 UTC", async () => {
    const { service } = setup("2026-10-24T08:15:00.000Z");
    const userId = await newUser();
    const expected = { used: 0, limit: LIMIT, resetsAt: "2026-10-25T00:00:00.000Z" };
    expect(await service.getUsage(userId)).toEqual(expected);

    await reserveTimes(service, userId, 3);
    expect(await service.getUsage(userId)).toEqual({ ...expected, used: 3 });
  });
});

describe("deleting a user (integration)", () => {
  it("cascades to their usage rows", async () => {
    const { service, clock } = setup();
    const userId = await newUser();
    const other = await newUser();
    await service.reserve(userId);
    clock.now = new Date("2026-10-25T12:00:00.000Z");
    await service.reserve(userId);
    await service.reserve(other);

    await integrationPrisma.user.delete({ where: { id: userId } });

    expect(await integrationPrisma.usageCounter.count({ where: { userId } })).toBe(0);
    expect(await integrationPrisma.usageCounter.count({ where: { userId: other } })).toBe(1);
  });
});
