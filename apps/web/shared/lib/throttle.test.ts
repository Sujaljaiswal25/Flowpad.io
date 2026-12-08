import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createThrottle } from "./throttle";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createThrottle", () => {
  it("runs at once, then at most once per interval with the latest call", () => {
    const run = vi.fn();
    const throttle = createThrottle(run, 50);
    throttle.call();
    expect(run).toHaveBeenCalledTimes(1);
    throttle.call();
    throttle.call();
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(49);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(200);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("over a long burst of calls runs about every 50 ms", () => {
    const run = vi.fn();
    const throttle = createThrottle(run, 50);
    for (let t = 0; t < 500; t += 5) {
      throttle.call();
      vi.advanceTimersByTime(5);
    }
    expect(run.mock.calls.length).toBeGreaterThanOrEqual(10);
    expect(run.mock.calls.length).toBeLessThanOrEqual(11);
  });

  it("flush runs a pending call now and only once", () => {
    const run = vi.fn();
    const throttle = createThrottle(run, 50);
    throttle.call();
    throttle.call();
    throttle.flush();
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("flush does nothing when no call is pending", () => {
    const run = vi.fn();
    const throttle = createThrottle(run, 50);
    throttle.call();
    throttle.flush();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("runNow runs at once, drops a pending call and starts a new interval", () => {
    const run = vi.fn();
    const throttle = createThrottle(run, 50);
    throttle.call();
    vi.advanceTimersByTime(30);
    throttle.call(); // pending, due at 50
    throttle.runNow();
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(40); // 70: the pending call was dropped
    expect(run).toHaveBeenCalledTimes(2);
    throttle.call(); // 70: still inside the interval that runNow started at 30
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(10); // 80
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("cancel drops a pending call", () => {
    const run = vi.fn();
    const throttle = createThrottle(run, 50);
    throttle.call();
    throttle.call();
    throttle.cancel();
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
