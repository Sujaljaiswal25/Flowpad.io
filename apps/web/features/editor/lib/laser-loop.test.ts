import { describe, expect, it, vi } from "vitest";
import type { FrameScheduler } from "@/shared/sync/frame-batcher";
import { createLaserLoop } from "./laser-loop";

/** Frames run only when the test calls `runFrame`. */
function fakeFrames() {
  const pending = new Map<number, () => void>();
  let nextId = 1;
  const scheduler: FrameScheduler = {
    schedule: (callback) => {
      const id = nextId++;
      pending.set(id, callback);
      return id;
    },
    cancel: (id) => {
      pending.delete(id);
    },
  };
  const runFrame = () => {
    const callbacks = [...pending.values()];
    pending.clear();
    for (const callback of callbacks) callback();
  };
  return { scheduler, runFrame, pendingCount: () => pending.size };
}

function setup(visibleFrames: number) {
  const frames = fakeFrames();
  let left = visibleFrames;
  const prune = vi.fn(() => left-- > 0);
  const draw = vi.fn();
  const loop = createLaserLoop({ prune, draw, now: () => 0, scheduler: frames.scheduler });
  return { ...frames, prune, draw, loop };
}

describe("createLaserLoop", () => {
  it("does nothing until kicked", () => {
    const { pendingCount, draw } = setup(3);
    expect(pendingCount()).toBe(0);
    expect(draw).not.toHaveBeenCalled();
  });

  it("draws once per frame while something is visible, then once more to clear, then stops", () => {
    const { loop, runFrame, pendingCount, draw } = setup(2);
    loop.kick();
    runFrame(); // visible
    runFrame(); // visible
    runFrame(); // nothing left: draws the empty frame and stops
    expect(draw).toHaveBeenCalledTimes(3);
    expect(pendingCount()).toBe(0);
  });

  it("a kick while running does not schedule a second frame", () => {
    const { loop, pendingCount } = setup(5);
    loop.kick();
    loop.kick();
    loop.kick();
    expect(pendingCount()).toBe(1);
  });

  it("starts again on the next kick after it stopped", () => {
    const { loop, runFrame, pendingCount } = setup(0);
    loop.kick();
    runFrame();
    expect(pendingCount()).toBe(0);
    loop.kick();
    expect(pendingCount()).toBe(1);
  });

  it("dispose cancels the pending frame and ignores later kicks", () => {
    const { loop, runFrame, pendingCount, draw } = setup(5);
    loop.kick();
    loop.dispose();
    expect(pendingCount()).toBe(0);
    loop.kick();
    runFrame();
    expect(pendingCount()).toBe(0);
    expect(draw).not.toHaveBeenCalled();
  });
});
