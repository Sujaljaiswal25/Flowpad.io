import { describe, expect, it, vi } from "vitest";
import { createCursorBatcher } from "./cursor-batcher";
import type { CursorPatch } from "./sync-adapter";

function manualFrames() {
  const pending = new Map<number, () => void>();
  let next = 1;
  return {
    schedule: vi.fn((callback: () => void) => {
      pending.set(next, callback);
      return next++;
    }),
    cancel: vi.fn((id: number) => pending.delete(id)),
    /** Runs every scheduled frame. */
    frame() {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback();
    },
    get size() {
      return pending.size;
    },
  };
}

const point = (x: number, lastSeen = 0) => ({ x, y: x, lastSeen, stale: false });

describe("createCursorBatcher", () => {
  it("applies once per frame, with the latest point per user", () => {
    const frames = manualFrames();
    const applied: CursorPatch[] = [];
    const batcher = createCursorBatcher((patch) => applied.push(patch), frames);
    batcher.push("a", point(1));
    batcher.push("a", point(2));
    batcher.push("b", point(3));
    expect(applied).toEqual([]);
    expect(frames.schedule).toHaveBeenCalledTimes(1);
    frames.frame();
    expect(applied).toEqual([
      new Map([
        ["a", point(2)],
        ["b", point(3)],
      ]),
    ]);
  });

  it("schedules nothing more until there is something new", () => {
    const frames = manualFrames();
    const apply = vi.fn();
    const batcher = createCursorBatcher(apply, frames);
    batcher.push("a", point(1));
    frames.frame();
    frames.frame();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it("20 users at 20 updates per second cost one apply per frame", () => {
    const frames = manualFrames();
    const apply = vi.fn();
    const batcher = createCursorBatcher(apply, frames);
    // One second at 60 fps: each user updates every third frame.
    for (let f = 0; f < 60; f++) {
      if (f % 3 === 0) for (let u = 0; u < 20; u++) batcher.push(`u${u}`, point(f));
      frames.frame();
    }
    expect(apply).toHaveBeenCalledTimes(20);
    for (const [patch] of apply.mock.calls as [CursorPatch][]) expect(patch.size).toBe(20);
  });

  it("drop() removes a user's queued point (user_left, cursor_left)", () => {
    const frames = manualFrames();
    const apply = vi.fn();
    const batcher = createCursorBatcher(apply, frames);
    batcher.push("a", point(1));
    batcher.push("b", point(2));
    batcher.drop("a");
    frames.frame();
    expect(apply).toHaveBeenCalledWith(new Map([["b", point(2)]]));
  });

  it("flush applies now; dispose drops the queue and the frame", () => {
    const frames = manualFrames();
    const apply = vi.fn();
    const batcher = createCursorBatcher(apply, frames);
    batcher.push("a", point(1));
    batcher.flush();
    expect(apply).toHaveBeenCalledTimes(1);
    batcher.push("b", point(2));
    batcher.dispose();
    expect(frames.cancel).toHaveBeenCalled();
    frames.frame();
    expect(apply).toHaveBeenCalledTimes(1);
  });
});
