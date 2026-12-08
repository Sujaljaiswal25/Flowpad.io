import type { FrameScheduler } from "@/shared/sync/frame-batcher";

// Redraws the laser trails once per animation frame, only while one is visible: the trails
// fade with time, so they need frames even when no pointer moves. Stops by itself once
// everything has faded (after drawing that last, empty frame) and for good on dispose.

const animationFrames: FrameScheduler = {
  schedule: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};

export interface LaserLoop {
  /** Something new to draw: runs the loop if it is not running. */
  kick(): void;
  dispose(): void;
}

export function createLaserLoop(input: {
  /** Drops what has faded; true while something is left to draw. */
  prune: (now: number) => boolean;
  /** Redraws the layer that shows the trails. */
  draw: () => void;
  now: () => number;
  scheduler?: FrameScheduler;
}): LaserLoop {
  const scheduler = input.scheduler ?? animationFrames;
  let frame: number | null = null;
  let disposed = false;

  const tick = () => {
    frame = null;
    const visible = input.prune(input.now());
    input.draw();
    if (visible && !disposed) frame = scheduler.schedule(tick);
  };

  return {
    kick() {
      if (!disposed && frame === null) frame = scheduler.schedule(tick);
    },
    dispose() {
      disposed = true;
      if (frame !== null) scheduler.cancel(frame);
      frame = null;
    },
  };
}
