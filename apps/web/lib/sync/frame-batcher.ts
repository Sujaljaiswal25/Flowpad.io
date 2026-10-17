import { shouldAccept } from "@repo/common";
import type { CanvasElement } from "@repo/common";

// Remote and batch updates are applied at most once per animation frame (LLD 8.8), so a burst
// of messages costs one store update and one redraw.
// TODO(phase 4): the WsAdapter pushes incoming elements_update batches here.

export interface FrameScheduler {
  schedule(callback: () => void): number;
  cancel(id: number): void;
}

const animationFrames: FrameScheduler = {
  schedule: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};

export interface FrameBatcher {
  /** Queues elements; they are applied at the next animation frame. */
  push(elements: readonly CanvasElement[]): void;
  /** Applies the queue now. */
  flush(): void;
  /** Drops the queue and the pending frame. */
  dispose(): void;
}

/**
 * Collects elements and calls `apply` once per frame with one copy per id (the copy
 * `shouldAccept` prefers, so a stale message queued after a newer one is dropped).
 */
export function createFrameBatcher(
  apply: (elements: CanvasElement[]) => void,
  scheduler: FrameScheduler = animationFrames,
): FrameBatcher {
  let queue = new Map<string, CanvasElement>();
  let frame: number | null = null;

  const flush = () => {
    if (frame !== null) scheduler.cancel(frame);
    frame = null;
    if (queue.size === 0) return;
    const batch = [...queue.values()];
    queue = new Map();
    apply(batch);
  };

  return {
    push(elements) {
      for (const element of elements) {
        if (shouldAccept(queue.get(element.id), element)) queue.set(element.id, element);
      }
      if (frame === null && queue.size > 0) frame = scheduler.schedule(flush);
    },
    flush,
    dispose() {
      if (frame !== null) scheduler.cancel(frame);
      frame = null;
      queue = new Map();
    },
  };
}
