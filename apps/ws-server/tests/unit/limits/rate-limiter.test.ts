import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { systemClock } from "../../../src/clock.js";
import { createTokenBucket, createViolationTracker } from "../../../src/limits/rate-limiter.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("createTokenBucket", () => {
  it("allows a burst up to capacity, then refuses", () => {
    const bucket = createTokenBucket({ capacity: 50, refillPerSecond: 30, clock: systemClock });
    for (let i = 0; i < 50; i++) expect(bucket.take(), `message ${i}`).toBe(true);
    expect(bucket.take()).toBe(false);
  });

  it("refills at the given rate, never above capacity", () => {
    const bucket = createTokenBucket({ capacity: 50, refillPerSecond: 30, clock: systemClock });
    for (let i = 0; i < 50; i++) bucket.take();
    vi.advanceTimersByTime(100); // 3 tokens
    expect([bucket.take(), bucket.take(), bucket.take(), bucket.take()]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    vi.advanceTimersByTime(60_000);
    let allowed = 0;
    while (bucket.take()) allowed++;
    expect(allowed).toBe(50);
  });

  it("sustains 30 per second", () => {
    const bucket = createTokenBucket({ capacity: 50, refillPerSecond: 30, clock: systemClock });
    for (let i = 0; i < 50; i++) bucket.take();
    let allowed = 0;
    for (let tick = 0; tick < 300; tick++) {
      vi.advanceTimersByTime(10);
      if (bucket.take()) allowed++;
    }
    // 3 seconds at 30 per second (fractional refills may land one short).
    expect(allowed).toBeGreaterThanOrEqual(89);
    expect(allowed).toBeLessThanOrEqual(90);
  });
});

describe("createViolationTracker", () => {
  it("trips on the 4th violation within 10 seconds", () => {
    const tracker = createViolationTracker({ limit: 3, windowMs: 10_000, clock: systemClock });
    expect([tracker.record(), tracker.record(), tracker.record()]).toEqual([false, false, false]);
    expect(tracker.record()).toBe(true);
  });

  it("forgets violations older than the window", () => {
    const tracker = createViolationTracker({ limit: 3, windowMs: 10_000, clock: systemClock });
    tracker.record();
    tracker.record();
    tracker.record();
    vi.advanceTimersByTime(10_001);
    expect(tracker.record()).toBe(false);
    expect(tracker.record()).toBe(false);
    expect(tracker.record()).toBe(false);
    expect(tracker.record()).toBe(true);
  });
});
