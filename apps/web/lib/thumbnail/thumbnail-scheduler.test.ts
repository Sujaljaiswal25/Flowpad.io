import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createThumbnailScheduler,
  THUMBNAIL_IDLE_MS,
  THUMBNAIL_MIN_INTERVAL_MS,
  type ThumbnailRunResult,
} from "./thumbnail-scheduler";

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(run: () => Promise<ThumbnailRunResult> = async () => "done") {
  const runFn = vi.fn(run);
  let allowed = true;
  const scheduler = createThumbnailScheduler({ run: runFn, canRun: () => allowed });
  return { scheduler, run: runFn, setAllowed: (value: boolean) => (allowed = value) };
}

describe("createThumbnailScheduler", () => {
  it("runs 10 s after the last local commit, once", async () => {
    const { scheduler, run } = setup();
    scheduler.noteLocalCommit();
    await vi.advanceTimersByTimeAsync(5000);
    scheduler.noteLocalCommit();
    await vi.advanceTimersByTimeAsync(THUMBNAIL_IDLE_MS - 1);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("never runs without a local commit", async () => {
    const { run } = setup();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(run).not.toHaveBeenCalled();
  });

  it("runs at most once every 30 s", async () => {
    const { scheduler, run } = setup();
    scheduler.noteLocalCommit();
    await vi.advanceTimersByTimeAsync(THUMBNAIL_IDLE_MS);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);
    scheduler.noteLocalCommit(); // at 12 s: idle would allow 22 s, the interval says 40 s
    await vi.advanceTimersByTimeAsync(THUMBNAIL_MIN_INTERVAL_MS - 2000 - 1);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    expect(Date.now()).toBe(THUMBNAIL_IDLE_MS + THUMBNAIL_MIN_INTERVAL_MS);
  });

  it("waits while it cannot run (hidden tab, offline, gesture, dialog), then runs", async () => {
    const { scheduler, run, setAllowed } = setup();
    setAllowed(false);
    scheduler.noteLocalCommit();
    await vi.advanceTimersByTimeAsync(THUMBNAIL_IDLE_MS * 3);
    expect(run).not.toHaveBeenCalled();
    setAllowed(true);
    await vi.advanceTimersByTimeAsync(THUMBNAIL_IDLE_MS);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("never overlaps runs; commits during a run are handled after it", async () => {
    let finish: (result: ThumbnailRunResult) => void = () => undefined;
    const { scheduler, run } = setup(
      () => new Promise<ThumbnailRunResult>((resolve) => (finish = resolve)),
    );
    scheduler.noteLocalCommit();
    await vi.advanceTimersByTimeAsync(THUMBNAIL_IDLE_MS);
    scheduler.noteLocalCommit();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(run).toHaveBeenCalledTimes(1);
    finish("done");
    await vi.advanceTimersByTimeAsync(THUMBNAIL_MIN_INTERVAL_MS);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("ignores failures silently; the next commit tries again", async () => {
    const { scheduler, run } = setup(async () => {
      throw new Error("network");
    });
    scheduler.noteLocalCommit();
    await vi.advanceTimersByTimeAsync(THUMBNAIL_IDLE_MS);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(run).toHaveBeenCalledTimes(1);
    scheduler.noteLocalCommit();
    await vi.advanceTimersByTimeAsync(THUMBNAIL_MIN_INTERVAL_MS);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("stops for good when a run says so (403, 404)", async () => {
    const { scheduler, run } = setup(async () => "stop");
    scheduler.noteLocalCommit();
    await vi.advanceTimersByTimeAsync(THUMBNAIL_IDLE_MS);
    scheduler.noteLocalCommit();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("uses a longer idle delay when set (large scenes)", async () => {
    const { scheduler, run } = setup();
    scheduler.setIdleDelay(30_000);
    scheduler.noteLocalCommit();
    await vi.advanceTimersByTimeAsync(29_999);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("dispose clears its timer", () => {
    const { scheduler } = setup();
    scheduler.noteLocalCommit();
    scheduler.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("cancelPending (downgrade to viewer)", () => {
  it("drops the pending run; the next local commit schedules again", async () => {
    const { scheduler, run } = setup();
    scheduler.noteLocalCommit();
    await vi.advanceTimersByTimeAsync(5000);
    scheduler.cancelPending();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(run).not.toHaveBeenCalled();
    scheduler.noteLocalCommit();
    await vi.advanceTimersByTimeAsync(THUMBNAIL_IDLE_MS);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
