import { describe, expect, it, vi } from "vitest";
import {
  createToastQueue,
  ERROR_TOAST_MS,
  MAX_WAITING_TOASTS,
  SUCCESS_TOAST_MS,
  toastDuration,
} from "./toast-queue";

const ok = (source: string, text = source) => ({ source, text, tone: "success" as const });
const err = (source: string, text = source) => ({ source, text, tone: "error" as const });
const info = (source: string, text = source) => ({ source, text, tone: "info" as const });

describe("toastDuration", () => {
  it("success and info 2.5 s, error 6 s", () => {
    expect(SUCCESS_TOAST_MS).toBe(2500);
    expect(ERROR_TOAST_MS).toBe(6000);
    expect(toastDuration({ tone: "success" })).toBe(2500);
    expect(toastDuration({ tone: "info" })).toBe(2500);
    expect(toastDuration({ tone: "error" })).toBe(6000);
  });
});

describe("createToastQueue", () => {
  it("keeps the info tone (notices that are neither success nor error)", () => {
    const queue = createToastQueue();
    queue.push(info("conflict", "View only"));
    expect(queue.current()).toMatchObject({ tone: "info" });
  });

  it("hasSource tells a StatusMessage whether its toast is still queued", () => {
    const queue = createToastQueue();
    const a = queue.push(ok("a"));
    queue.push(ok("b"));
    expect(queue.hasSource("a")).toBe(true);
    expect(queue.hasSource("b")).toBe(true);
    queue.dismiss(a.id);
    expect(queue.hasSource("a")).toBe(false);
    expect(queue.hasSource("missing")).toBe(false);
  });

  it("is empty at first", () => {
    const queue = createToastQueue();
    expect(queue.current()).toBeNull();
    expect(queue.size()).toBe(0);
  });

  it("shows one toast at a time, in arrival order", () => {
    const queue = createToastQueue();
    const a = queue.push(ok("menu", "Copied"));
    queue.push(err("hint", "View only"));
    expect(queue.current()).toEqual(a);
    queue.dismiss(a.id);
    expect(queue.current()).toMatchObject({ source: "hint", text: "View only", tone: "error" });
    queue.dismiss(queue.current()!.id);
    expect(queue.current()).toBeNull();
  });

  it("gives every push a new id, so the visible toast's timer restarts when it is replaced", () => {
    const queue = createToastQueue();
    const a = queue.push(ok("menu", "Copied"));
    const b = queue.push(ok("menu", "Copied again"));
    expect(b.id).not.toBe(a.id);
    expect(queue.current()).toEqual(b);
  });

  it("a new message from the same source replaces its toast in place (never two from one source)", () => {
    const queue = createToastQueue();
    queue.push(ok("menu", "first"));
    queue.push(ok("hint", "hint"));
    queue.push(err("menu", "second"));
    expect(queue.size()).toBe(2);
    expect(queue.current()).toMatchObject({ source: "menu", text: "second", tone: "error" });
  });

  it("dismissSource removes that source's toast, visible or waiting", () => {
    const queue = createToastQueue();
    queue.push(ok("a"));
    queue.push(ok("b"));
    queue.push(ok("c"));
    queue.dismissSource("b");
    expect(queue.size()).toBe(2);
    queue.dismissSource("a");
    expect(queue.current()).toMatchObject({ source: "c" });
    queue.dismissSource("missing");
    expect(queue.size()).toBe(1);
  });

  it("dismiss with an old id does nothing (a stale timer cannot hide the replacement)", () => {
    const queue = createToastQueue();
    const old = queue.push(ok("menu", "old"));
    const fresh = queue.push(ok("menu", "new"));
    queue.dismiss(old.id);
    expect(queue.current()).toEqual(fresh);
  });

  it("keeps at most MAX_WAITING_TOASTS waiting; the oldest waiting one is dropped, never the visible one", () => {
    const queue = createToastQueue();
    const visible = queue.push(ok("visible"));
    for (let i = 0; i < MAX_WAITING_TOASTS + 2; i += 1) queue.push(ok(`s${i}`));
    expect(queue.size()).toBe(MAX_WAITING_TOASTS + 1);
    expect(queue.current()).toEqual(visible);
    queue.dismiss(visible.id);
    expect(queue.current()).toMatchObject({ source: "s2" });
  });

  it("notifies subscribers on every change and stops after unsubscribe", () => {
    const queue = createToastQueue();
    const listener = vi.fn();
    const unsubscribe = queue.subscribe(listener);
    const a = queue.push(ok("a"));
    queue.dismiss(a.id);
    expect(listener).toHaveBeenCalledTimes(2);
    queue.dismiss(a.id); // nothing changed
    queue.dismissSource("nobody");
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    queue.push(ok("b"));
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("current() keeps its identity until the visible toast changes (safe for useSyncExternalStore)", () => {
    const queue = createToastQueue();
    queue.push(ok("a"));
    const first = queue.current();
    queue.push(ok("b"));
    expect(queue.current()).toBe(first);
  });
});
