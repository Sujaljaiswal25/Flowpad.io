import { describe, expect, it } from "vitest";
import { AltGuard } from "./alt-guard";

describe("AltGuard (keeps a canvas Alt gesture from opening the browser menu)", () => {
  it("is idle at first: Alt keys are left alone", () => {
    const guard = new AltGuard();
    expect(guard.shouldPrevent("keydown", false)).toBe(false);
    expect(guard.shouldPrevent("keyup", false)).toBe(false);
  });

  it("an Alt pointer-down on the canvas makes it prevent Alt keydown and the next Alt keyup", () => {
    const guard = new AltGuard();
    guard.pointerDown({ altKey: true, onCanvas: true });
    expect(guard.shouldPrevent("keydown", false)).toBe(true);
    expect(guard.shouldPrevent("keyup", false)).toBe(true);
    // The keyup ends it.
    expect(guard.shouldPrevent("keyup", false)).toBe(false);
    expect(guard.shouldPrevent("keydown", false)).toBe(false);
  });

  it("stays armed after the drag ends, until Alt is released (drag, release mouse, then release Alt)", () => {
    const guard = new AltGuard();
    guard.pointerDown({ altKey: true, onCanvas: true });
    // (pointerup and pointermove do not touch the guard)
    expect(guard.shouldPrevent("keyup", false)).toBe(true);
  });

  it("a pointer-down without Alt clears it", () => {
    const guard = new AltGuard();
    guard.pointerDown({ altKey: true, onCanvas: true });
    guard.pointerDown({ altKey: false, onCanvas: true });
    expect(guard.shouldPrevent("keyup", false)).toBe(false);
  });

  it("window blur clears it", () => {
    const guard = new AltGuard();
    guard.pointerDown({ altKey: true, onCanvas: true });
    guard.blur();
    expect(guard.shouldPrevent("keyup", false)).toBe(false);
  });

  it("Alt pointer-downs outside the canvas (overlays, toolbar) do not arm it", () => {
    const guard = new AltGuard();
    guard.pointerDown({ altKey: true, onCanvas: false });
    expect(guard.shouldPrevent("keyup", false)).toBe(false);
  });

  it("never prevents while a text field or overlay control has focus", () => {
    const guard = new AltGuard();
    guard.pointerDown({ altKey: true, onCanvas: true });
    expect(guard.shouldPrevent("keydown", true)).toBe(false);
    expect(guard.shouldPrevent("keyup", true)).toBe(false);
  });
});
