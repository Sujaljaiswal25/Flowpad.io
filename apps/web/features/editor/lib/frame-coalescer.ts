import type { FrameScheduler } from "@/shared/sync/frame-batcher";

// Pointer events can arrive faster than the screen refreshes (high-rate mice send up to
// 1,000 per second). Gestures push every event here and the store is updated at most once
// per animation frame (LLD 8.8).

const animationFrames: FrameScheduler = {
  schedule: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};

export interface FrameCoalescer<T> {
  push(value: T): void;
  /** Applies the pending value now (call before ending the gesture). */
  flush(): void;
  /** Drops the pending value. */
  cancel(): void;
}

/** Calls `apply` once per frame with the latest value (or the values combined by `merge`). */
export function createFrameCoalescer<T>(
  apply: (value: T) => void,
  merge: (pending: T, next: T) => T = (_pending, next) => next,
  scheduler: FrameScheduler = animationFrames,
): FrameCoalescer<T> {
  let pending: { value: T } | null = null;
  let frame: number | null = null;

  const cancel = () => {
    if (frame !== null) scheduler.cancel(frame);
    frame = null;
    pending = null;
  };
  const flush = () => {
    const current = pending;
    cancel();
    if (current) apply(current.value);
  };

  return {
    push(value) {
      pending = pending ? { value: merge(pending.value, value) } : { value };
      if (frame === null) frame = scheduler.schedule(flush);
    },
    flush,
    cancel,
  };
}
