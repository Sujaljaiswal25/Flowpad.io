import { describe, expect, it } from "vitest";
import { createFrameCoalescer } from "./frame-coalescer";

function fakeScheduler() {
  let next = 1;
  const pending = new Map<number, () => void>();
  return {
    schedule: (cb: () => void) => {
      pending.set(next, cb);
      return next++;
    },
    cancel: (id: number) => pending.delete(id),
    frame: () => {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const cb of callbacks) cb();
    },
    get size() {
      return pending.size;
    },
  };
}

describe("createFrameCoalescer", () => {
  it("applies only the latest value, once, at the next frame", () => {
    const frames = fakeScheduler();
    const applied: number[] = [];
    const c = createFrameCoalescer<number>((v) => applied.push(v), undefined, frames);
    c.push(1);
    c.push(2);
    c.push(3);
    expect(frames.size).toBe(1);
    expect(applied).toEqual([]);
    frames.frame();
    expect(applied).toEqual([3]);
    frames.frame();
    expect(applied).toEqual([3]);
  });

  it("merges values with the merge function (e.g. summing pan deltas)", () => {
    const frames = fakeScheduler();
    const applied: number[] = [];
    const c = createFrameCoalescer<number>(
      (v) => applied.push(v),
      (a, b) => a + b,
      frames,
    );
    c.push(1);
    c.push(2);
    frames.frame();
    c.push(5);
    frames.frame();
    expect(applied).toEqual([3, 5]);
  });

  it("flush applies the pending value now; cancel drops it", () => {
    const frames = fakeScheduler();
    const applied: number[] = [];
    const c = createFrameCoalescer<number>((v) => applied.push(v), undefined, frames);
    c.push(1);
    c.flush();
    expect(applied).toEqual([1]);
    expect(frames.size).toBe(0);
    c.flush();
    c.push(2);
    c.cancel();
    frames.frame();
    expect(applied).toEqual([1]);
  });
});
