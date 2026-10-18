import { describe, expect, it } from "vitest";
import { formatEdited } from "./relative-time";

const NOW = Date.parse("2026-10-18T12:00:00.000Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("formatEdited", () => {
  it("says just now for the last 45 seconds", () => {
    expect(formatEdited(ago(0), NOW)).toBe("Edited just now");
    expect(formatEdited(ago(44 * SECOND), NOW)).toBe("Edited just now");
  });

  it("treats future timestamps (clock skew) as just now", () => {
    expect(formatEdited(ago(-5 * MINUTE), NOW)).toBe("Edited just now");
    expect(formatEdited(ago(-400 * DAY), NOW)).toBe("Edited just now");
  });

  it("uses the largest whole unit", () => {
    const cases: [number, string][] = [
      [45 * SECOND, "Edited 1 minute ago"],
      [5 * MINUTE, "Edited 5 minutes ago"],
      [59 * MINUTE, "Edited 59 minutes ago"],
      [HOUR, "Edited 1 hour ago"],
      [3 * HOUR + 59 * MINUTE, "Edited 3 hours ago"],
      [DAY, "Edited yesterday"],
      [3 * DAY, "Edited 3 days ago"],
      [14 * DAY, "Edited 2 weeks ago"],
      [60 * DAY, "Edited 2 months ago"],
      [400 * DAY, "Edited last year"],
      [800 * DAY, "Edited 2 years ago"],
    ];
    for (const [ms, text] of cases) expect(formatEdited(ago(ms), NOW), String(ms)).toBe(text);
  });

  it("falls back to plain Edited for an unreadable date", () => {
    expect(formatEdited("not a date", NOW)).toBe("Edited");
  });
});
