// When to make a dashboard thumbnail (task 3.7): about 10 s after the user's last LOCAL
// commit, at most once every 30 s, never two at once, and only when `canRun` says the
// editor is idle. Remote updates never trigger it. Failures are ignored: the next local
// commit tries again.

export const THUMBNAIL_IDLE_MS = 10_000;
export const THUMBNAIL_MIN_INTERVAL_MS = 30_000;

/** "stop": never again on this page (no permission, canvas gone). */
export type ThumbnailRunResult = "done" | "skipped" | "stop";

type SchedulerOptions = {
  /** Makes and uploads the thumbnail (it decides "unchanged" from the exact signature). */
  run: () => Promise<ThumbnailRunResult>;
  /** Visible tab, online, no gesture, text edit or dialog. Checked when the timer fires. */
  canRun: () => boolean;
};

export function createThumbnailScheduler({ run, canRun }: SchedulerOptions) {
  let idleMs = THUMBNAIL_IDLE_MS;
  /** Local commits seen, and the count the last run covered. */
  let commits = 0;
  let handled = 0;
  let lastRunAt = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let stopped = false;

  function schedule(delay?: number) {
    clearTimeout(timer);
    timer = undefined;
    if (stopped || running || commits === handled) return;
    const wait = delay ?? Math.max(idleMs, lastRunAt + THUMBNAIL_MIN_INTERVAL_MS - Date.now());
    timer = setTimeout(() => void fire(), wait);
  }

  async function fire() {
    timer = undefined;
    if (stopped || running || commits === handled) return;
    if (!canRun()) {
      schedule(idleMs);
      return;
    }
    running = true;
    const covered = commits;
    lastRunAt = Date.now();
    try {
      if ((await run()) === "stop") stopped = true;
    } catch {
      // Ignored: a thumbnail is a nicety; the next local commit tries again.
    } finally {
      handled = covered;
      running = false;
      schedule();
    }
  }

  return {
    /** Called from the commit path (the store's localCommits counter), never for remote updates. */
    noteLocalCommit() {
      if (stopped) return;
      commits++;
      schedule();
    },
    /**
     * Forgets the commits seen so far (the user became a viewer): no run, no polling. The
     * next local commit (after an upgrade) schedules again.
     */
    cancelPending() {
      clearTimeout(timer);
      timer = undefined;
      handled = commits;
    },
    /** A longer wait for scenes whose thumbnail is slow to make. */
    setIdleDelay(ms: number) {
      idleMs = ms;
    },
    dispose() {
      stopped = true;
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
