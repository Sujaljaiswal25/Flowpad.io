import { createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { createFrameBatcher } from "./frame-batcher";

function fakeScheduler() {
  let next = 1;
  const pending = new Map<number, () => void>();
  return {
    schedule: (cb: () => void) => {
      const id = next++;
      pending.set(id, cb);
      return id;
    },
    cancel: (id: number) => pending.delete(id),
    /** Runs the frame callbacks queued so far. */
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

const el = (id: string, version: number, versionNonce = 1): CanvasElement => ({
  ...createElement({ type: "rectangle", id }),
  version,
  versionNonce,
});

describe("createFrameBatcher", () => {
  it("applies everything queued during a frame once, at the next frame", () => {
    const frames = fakeScheduler();
    const applied: CanvasElement[][] = [];
    const batcher = createFrameBatcher((batch) => applied.push(batch), frames);
    batcher.push([el("a", 2)]);
    batcher.push([el("b", 2), el("c", 2)]);
    expect(applied).toEqual([]);
    expect(frames.size).toBe(1); // one frame requested, not three
    frames.frame();
    expect(applied.map((b) => b.map((e) => e.id))).toEqual([["a", "b", "c"]]);
    frames.frame();
    expect(applied).toHaveLength(1);
  });

  it("keeps one copy per id: the one shouldAccept prefers", () => {
    const frames = fakeScheduler();
    const applied: CanvasElement[][] = [];
    const batcher = createFrameBatcher((batch) => applied.push(batch), frames);
    batcher.push([el("a", 3, 0)]);
    batcher.push([el("a", 2)]); // stale: older version
    batcher.push([el("a", 3, 7)]); // same version, higher nonce loses
    frames.frame();
    expect(applied[0]).toHaveLength(1);
    expect(applied[0]?.[0]).toMatchObject({ version: 3, versionNonce: 0 });
  });

  it("dispose drops the queue and the pending frame", () => {
    const frames = fakeScheduler();
    const applied: CanvasElement[][] = [];
    const batcher = createFrameBatcher((batch) => applied.push(batch), frames);
    batcher.push([el("a", 2)]);
    batcher.dispose();
    expect(frames.size).toBe(0);
    frames.frame();
    expect(applied).toEqual([]);
  });

  it("flush applies at once (e.g. before the page hides)", () => {
    const frames = fakeScheduler();
    const applied: CanvasElement[][] = [];
    const batcher = createFrameBatcher((batch) => applied.push(batch), frames);
    batcher.push([el("a", 2)]);
    batcher.flush();
    expect(applied).toHaveLength(1);
    expect(frames.size).toBe(0);
    batcher.flush();
    expect(applied).toHaveLength(1);
  });
});
