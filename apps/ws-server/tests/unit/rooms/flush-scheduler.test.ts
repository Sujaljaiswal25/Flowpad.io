import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { systemClock } from "../../../src/clock.js";
import { createFlushScheduler, type FlushOutcome } from "../../../src/rooms/flush-scheduler.js";

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(flush: () => Promise<FlushOutcome> = async () => "saved") {
  const flushFn = vi.fn(flush);
  const onFailure = vi.fn();
  const onMissing = vi.fn();
  const scheduler = createFlushScheduler({
    clock: systemClock,
    flush: flushFn,
    onFailure,
    onMissing,
  });
  return { scheduler, flush: flushFn, onFailure, onMissing };
}

/** A flush that stays pending until `resolve` is called. */
function deferred() {
  let resolve!: (outcome: FlushOutcome) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<FlushOutcome>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("createFlushScheduler", () => {
  it("flushes 2 seconds after the last change", async () => {
    const { scheduler, flush } = setup();
    scheduler.markDirty();
    await vi.advanceTimersByTimeAsync(1500);
    scheduler.markDirty();
    await vi.advanceTimersByTimeAsync(1999);
    expect(flush).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(flush).toHaveBeenCalledTimes(1);
    expect(scheduler.isDirty()).toBe(false);
  });

  it("flushes at most 10 seconds after the first unsaved change, even with constant edits", async () => {
    const { scheduler, flush } = setup();
    for (let t = 0; t < 10_000; t += 1000) {
      scheduler.markDirty();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(flush).toHaveBeenCalledTimes(1);
    expect(Date.now()).toBe(10_000);
  });

  it("never runs two flushes at once; a change during a flush keeps the room dirty", async () => {
    const first = deferred();
    const { scheduler, flush } = setup();
    flush.mockImplementationOnce(() => first.promise);
    scheduler.markDirty();
    await vi.advanceTimersByTimeAsync(2000);
    expect(flush).toHaveBeenCalledTimes(1);

    scheduler.markDirty();
    expect(scheduler.isDirty()).toBe(true);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(flush).toHaveBeenCalledTimes(1);

    first.resolve("saved");
    // The change made during the flush has waited longer than 10 s: flushed right away.
    await vi.advanceTimersByTimeAsync(0);
    expect(flush).toHaveBeenCalledTimes(2);
    expect(scheduler.isDirty()).toBe(false);
  });

  it("keeps the room dirty after a failure and retries with backoff", async () => {
    const { scheduler, flush, onFailure } = setup();
    flush
      .mockRejectedValueOnce(new Error("db down"))
      .mockRejectedValueOnce(new Error("db down"))
      .mockResolvedValueOnce("saved");
    scheduler.markDirty();
    await vi.advanceTimersByTimeAsync(2000);
    expect(flush).toHaveBeenCalledTimes(1);
    expect(scheduler.isDirty()).toBe(true);
    expect(onFailure).toHaveBeenLastCalledWith(expect.any(Error), 1, 1000);

    await vi.advanceTimersByTimeAsync(999);
    expect(flush).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(flush).toHaveBeenCalledTimes(2);
    expect(onFailure).toHaveBeenLastCalledWith(expect.any(Error), 2, 2000);

    // A new change does not cut the backoff short.
    scheduler.markDirty();
    await vi.advanceTimersByTimeAsync(1999);
    expect(flush).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(flush).toHaveBeenCalledTimes(3);
    expect(scheduler.isDirty()).toBe(false);
  });

  it("caps the backoff at 30 seconds", async () => {
    const { scheduler, flush, onFailure } = setup(async () => {
      throw new Error("db down");
    });
    scheduler.markDirty();
    await vi.advanceTimersByTimeAsync(2000 + 1000 + 2000 + 4000 + 8000 + 16000 + 30000);
    expect(flush).toHaveBeenCalledTimes(7);
    expect(onFailure.mock.calls.map((call) => call[2])).toEqual([
      1000, 2000, 4000, 8000, 16000, 30000, 30000,
    ]);
    scheduler.dispose();
  });

  it("flushNow flushes a dirty room at once and skips a clean one", async () => {
    const { scheduler, flush } = setup();
    expect(await scheduler.flushNow()).toBe("clean");
    expect(flush).not.toHaveBeenCalled();
    scheduler.markDirty();
    expect(await scheduler.flushNow()).toBe("saved");
    expect(flush).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("flushNow waits for a running flush, then flushes changes made during it", async () => {
    const first = deferred();
    const { scheduler, flush } = setup();
    flush.mockImplementationOnce(() => first.promise);
    scheduler.markDirty();
    await vi.advanceTimersByTimeAsync(2000);
    scheduler.markDirty();
    const done = scheduler.flushNow();
    expect(flush).toHaveBeenCalledTimes(1);
    first.resolve("saved");
    expect(await done).toBe("saved");
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it("flushNow reports a failure and keeps the retry scheduled", async () => {
    const { scheduler, flush } = setup();
    flush.mockRejectedValueOnce(new Error("db down"));
    scheduler.markDirty();
    expect(await scheduler.flushNow()).toBe("failed");
    expect(scheduler.isDirty()).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it("stops after a missing canvas and tells the room", async () => {
    const { scheduler, flush, onMissing } = setup(async () => "missing");
    scheduler.markDirty();
    await vi.advanceTimersByTimeAsync(2000);
    expect(onMissing).toHaveBeenCalledTimes(1);
    scheduler.markDirty();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("dispose cancels a pending flush", async () => {
    const { scheduler, flush } = setup();
    scheduler.markDirty();
    scheduler.dispose();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(flush).not.toHaveBeenCalled();
  });
});
