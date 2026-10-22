import type { Clock, TimerHandle } from "../clock.js";

// When a room's scene is written to the database (LLD 6.5): 2 s after the last change, at
// most 10 s after the first unsaved one. One flush at a time; a failure keeps the room dirty
// and retries with backoff. The flush callback snapshots the scene when it starts, so
// changes made during a flush are left for the next one.

/** "missing": the canvas no longer exists; the scheduler stops. */
export type FlushOutcome = "saved" | "missing";

export type FlushResult = FlushOutcome | "failed" | "clean";

export type FlushTimings = {
  debounceMs: number;
  maxWaitMs: number;
  retryBaseMs: number;
  retryMaxMs: number;
};

export const DEFAULT_FLUSH_TIMINGS: FlushTimings = {
  debounceMs: 2000,
  maxWaitMs: 10_000,
  retryBaseMs: 1000,
  retryMaxMs: 30_000,
};

type SchedulerOptions = {
  clock: Clock;
  flush: () => Promise<FlushOutcome>;
  /** After a failed flush; `retryInMs` is the backoff before the next try. */
  onFailure: (error: unknown, attempt: number, retryInMs: number) => void;
  onMissing: () => void;
  timings?: FlushTimings;
};

export type FlushScheduler = ReturnType<typeof createFlushScheduler>;

export function createFlushScheduler({
  clock,
  flush,
  onFailure,
  onMissing,
  timings = DEFAULT_FLUSH_TIMINGS,
}: SchedulerOptions) {
  let dirty = false;
  /** First change not yet in a successful flush (for maxWait). */
  let dirtySince: number | undefined;
  let lastChange = 0;
  let running: Promise<FlushResult> | undefined;
  let timer: TimerHandle | undefined;
  let failures = 0;
  let retryAt: number | undefined;
  let stopped = false;

  const clearTimer = () => {
    clock.clearTimeout(timer);
    timer = undefined;
  };

  function schedule() {
    if (stopped || running || !dirty) return;
    let due = Math.min(
      lastChange + timings.debounceMs,
      (dirtySince ?? lastChange) + timings.maxWaitMs,
    );
    if (retryAt !== undefined) due = Math.max(due, retryAt);
    clearTimer();
    timer = clock.setTimeout(() => void run(), Math.max(0, due - clock.now()));
  }

  function run(): Promise<FlushResult> {
    if (running) return running;
    if (stopped) return Promise.resolve("missing");
    if (!dirty) return Promise.resolve("clean");
    clearTimer();
    const since = dirtySince;
    dirty = false;
    dirtySince = undefined;
    running = (async (): Promise<FlushResult> => {
      try {
        const outcome = await flush();
        failures = 0;
        retryAt = undefined;
        if (outcome === "missing") {
          stopped = true;
          onMissing();
        }
        return outcome;
      } catch (error) {
        // No change during the failed flush: only the backoff decides the retry, not the
        // debounce of the old change.
        if (!dirty) lastChange = Number.NEGATIVE_INFINITY;
        dirty = true;
        dirtySince = Math.min(since ?? clock.now(), dirtySince ?? Infinity);
        failures++;
        const delay = Math.min(timings.retryBaseMs * 2 ** (failures - 1), timings.retryMaxMs);
        retryAt = clock.now() + delay;
        onFailure(error, failures, delay);
        return "failed";
      } finally {
        running = undefined;
        schedule();
      }
    })();
    return running;
  }

  return {
    markDirty() {
      if (stopped) return;
      const now = clock.now();
      dirty = true;
      dirtySince ??= now;
      lastChange = now;
      schedule();
    },
    /** Flushes now (after any running flush), ignoring the debounce and the backoff. */
    async flushNow(): Promise<FlushResult> {
      if (running) {
        const outcome = await running;
        if (!dirty || stopped) return outcome;
      }
      return run();
    },
    isDirty: () => dirty,
    isFlushing: () => running !== undefined,
    /** A flush (debounce or retry) is scheduled. */
    hasTimer: () => timer !== undefined,
    dispose() {
      stopped = true;
      clearTimer();
    },
  };
}
