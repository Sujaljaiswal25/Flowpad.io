import type { Clock } from "../clock.js";

// Per-connection limits (LLD 6.7).

/** A token bucket: bursts up to `capacity`, refilled continuously at `refillPerSecond`. */
export function createTokenBucket({
  capacity,
  refillPerSecond,
  clock,
}: {
  capacity: number;
  refillPerSecond: number;
  clock: Clock;
}) {
  let tokens = capacity;
  let last = clock.now();
  return {
    take(): boolean {
      const now = clock.now();
      tokens = Math.min(capacity, tokens + ((now - last) / 1000) * refillPerSecond);
      last = now;
      if (tokens < 1) return false;
      tokens -= 1;
      return true;
    },
  };
}

/** Counts violations in a sliding window. `record()` is true once there are more than `limit`. */
export function createViolationTracker({
  limit,
  windowMs,
  clock,
}: {
  limit: number;
  windowMs: number;
  clock: Clock;
}) {
  let times: number[] = [];
  return {
    record(): boolean {
      const now = clock.now();
      times = times.filter((time) => now - time < windowMs);
      times.push(now);
      return times.length > limit;
    },
  };
}
