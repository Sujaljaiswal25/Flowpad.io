import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Compares a presented secret with the configured one in constant time. Both are hashed
 * first, so the comparison never depends on (or leaks) the lengths. An empty configured
 * secret never matches.
 */
export function secretsEqual(expected: string, presented: string): boolean {
  if (expected.length === 0) return false;
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(presented).digest();
  return timingSafeEqual(a, b);
}
