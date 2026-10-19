import type { FrameScheduler } from "./frame-batcher";
import type { CursorPatch, RemoteCursor } from "./sync-adapter";

// Remote cursors reach the store at most once per animation frame (like elements, LLD 8.8):
// 20 users at 20 updates per second cost one store update per frame, not 400 per second.

const animationFrames: FrameScheduler = {
  schedule: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};

export interface CursorBatcher {
  /** Queues the latest point of `userId` for the next frame. */
  push(userId: string, cursor: RemoteCursor): void;
  /** Forgets a queued point (the cursor is being removed now). */
  drop(userId: string): void;
  flush(): void;
  dispose(): void;
}

export function createCursorBatcher(
  apply: (patch: CursorPatch) => void,
  scheduler: FrameScheduler = animationFrames,
): CursorBatcher {
  let queue = new Map<string, RemoteCursor>();
  let frame: number | null = null;

  const cancelFrame = () => {
    if (frame !== null) scheduler.cancel(frame);
    frame = null;
  };

  const flush = () => {
    cancelFrame();
    if (queue.size === 0) return;
    const patch = queue;
    queue = new Map();
    apply(patch);
  };

  return {
    push(userId, cursor) {
      queue.set(userId, cursor);
      if (frame === null) frame = scheduler.schedule(flush);
    },
    drop(userId) {
      queue.delete(userId);
    },
    flush,
    dispose() {
      cancelFrame();
      queue = new Map();
    },
  };
}
