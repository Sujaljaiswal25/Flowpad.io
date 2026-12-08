/**
 * Runs `run` at once, then at most once per `intervalMs` (trailing call with the latest
 * state). `flush` runs a pending call now; `cancel` drops it; `runNow` runs at once whatever
 * the interval, drops a pending call and starts a new interval. Used for move commits (LLD 8.5)
 * and cursors (`runNow` for a laser flag change).
 */
export function createThrottle(run: () => void, intervalMs: number) {
  let lastRun = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const fire = () => {
    timer = undefined;
    lastRun = Date.now();
    run();
  };

  return {
    call() {
      const wait = lastRun + intervalMs - Date.now();
      if (wait <= 0 && timer === undefined) fire();
      else if (timer === undefined) timer = setTimeout(fire, Math.max(0, wait));
    },
    flush() {
      if (timer === undefined) return;
      clearTimeout(timer);
      fire();
    },
    cancel() {
      clearTimeout(timer);
      timer = undefined;
    },
    runNow() {
      clearTimeout(timer);
      fire();
    },
  };
}

export type Throttle = ReturnType<typeof createThrottle>;
