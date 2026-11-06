import { afterEach, describe, expect, it, vi } from "vitest";
import { nextUtcMidnight, utcDay } from "../../../../src/features/ai/usageService.js";

// The date logic with a fake clock. The counter itself is tested against PostgreSQL in
// usageService.int.test.ts.

const at = (iso: string) => new Date(iso);

describe("utcDay", () => {
  it("is the UTC calendar day as YYYY-MM-DD", () => {
    expect(utcDay(at("2026-10-24T12:00:00.000Z"))).toBe("2026-10-24");
  });

  it("changes exactly at 00:00:00 UTC", () => {
    expect(utcDay(at("2026-10-24T23:59:59.999Z"))).toBe("2026-10-24");
    expect(utcDay(at("2026-10-25T00:00:00.000Z"))).toBe("2026-10-25");
  });

  it("rolls over months and years", () => {
    expect(utcDay(at("2026-12-31T23:59:59.000Z"))).toBe("2026-12-31");
    expect(utcDay(at("2027-01-01T00:00:00.000Z"))).toBe("2027-01-01");
  });
});

describe("nextUtcMidnight", () => {
  it("is the next 00:00 UTC, also from 23:59:59 and from exactly midnight", () => {
    expect(nextUtcMidnight(at("2026-10-24T12:34:56.000Z")).toISOString()).toBe(
      "2026-10-25T00:00:00.000Z",
    );
    expect(nextUtcMidnight(at("2026-10-24T23:59:59.999Z")).toISOString()).toBe(
      "2026-10-25T00:00:00.000Z",
    );
    expect(nextUtcMidnight(at("2026-10-25T00:00:00.000Z")).toISOString()).toBe(
      "2026-10-26T00:00:00.000Z",
    );
  });

  it("rolls over months and years", () => {
    expect(nextUtcMidnight(at("2026-02-28T10:00:00.000Z")).toISOString()).toBe(
      "2026-03-01T00:00:00.000Z",
    );
    expect(nextUtcMidnight(at("2026-12-31T23:00:00.000Z")).toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
  });
});

describe("in a non-UTC server time zone (Asia/Kolkata, UTC+5:30)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("still uses the UTC day, not the local one", () => {
    vi.stubEnv("TZ", "Asia/Kolkata");
    // Proves the zone took effect: local time is 5h30 ahead of UTC.
    expect(at("2026-10-24T20:00:00.000Z").getTimezoneOffset()).toBe(-330);

    // 20:00 UTC is already 01:30 on the 25th in Kolkata: still the 24th in UTC.
    expect(utcDay(at("2026-10-24T20:00:00.000Z"))).toBe("2026-10-24");
    // 00:00 UTC is 05:30 local: the UTC day has just changed.
    expect(utcDay(at("2026-10-25T00:00:00.000Z"))).toBe("2026-10-25");
    expect(nextUtcMidnight(at("2026-10-24T20:00:00.000Z")).toISOString()).toBe(
      "2026-10-25T00:00:00.000Z",
    );
  });
});
