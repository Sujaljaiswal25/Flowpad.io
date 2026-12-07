import { describe, expect, it } from "vitest";
import { FLOATING_GAP, FLOATING_MARGIN, floatingPosition } from "./floating-position";
import { floatingSide } from "./floating-position";

const VIEW = { width: 1000, height: 800 };
const MENU = { width: 200, height: 160 };
// A 40 x 32 trigger.
const at = (left: number, top: number) => ({ left, top, width: 40, height: 32 });

describe("floatingPosition", () => {
  it("bottom-start: below the trigger, left edges aligned", () => {
    const pos = floatingPosition(at(100, 100), MENU, VIEW, "bottom-start");
    expect(pos).toEqual({ left: 100, top: 132 + FLOATING_GAP, placement: "bottom-start" });
  });

  it("bottom-end: below, right edges aligned", () => {
    const pos = floatingPosition(at(500, 100), MENU, VIEW, "bottom-end");
    expect(pos).toEqual({ left: 540 - 200, top: 132 + FLOATING_GAP, placement: "bottom-end" });
  });

  it("top-start and top-end: above the trigger", () => {
    expect(floatingPosition(at(100, 500), MENU, VIEW, "top-start")).toEqual({
      left: 100,
      top: 500 - FLOATING_GAP - 160,
      placement: "top-start",
    });
    expect(floatingPosition(at(500, 500), MENU, VIEW, "top-end").left).toBe(340);
  });

  it("top and bottom (tooltips) are centered on the trigger", () => {
    const tip = { width: 80, height: 24 };
    expect(floatingPosition(at(300, 300), tip, VIEW, "top")).toEqual({
      left: 320 - 40,
      top: 300 - FLOATING_GAP - 24,
      placement: "top",
    });
    expect(floatingPosition(at(300, 300), tip, VIEW, "bottom").top).toBe(332 + FLOATING_GAP);
  });

  it("flips to the top when there is no room below but room above", () => {
    const pos = floatingPosition(at(100, 740), MENU, VIEW, "bottom-start");
    expect(pos.placement).toBe("top-start");
    expect(pos.top).toBe(740 - FLOATING_GAP - 160);
  });

  it("flips to the bottom when there is no room above (a trigger at the top of the screen)", () => {
    const pos = floatingPosition(at(100, 10), { width: 80, height: 24 }, VIEW, "top");
    expect(pos.placement).toBe("bottom");
    expect(pos.top).toBe(42 + FLOATING_GAP);
  });

  it("with room on neither side, takes the larger side and clamps inside the viewport", () => {
    const tall = { width: 200, height: 500 };
    const pos = floatingPosition(at(100, 380), tall, VIEW, "bottom-start");
    // 380 above vs 388 below: stays below, clamped so the bottom edge is inside the margin.
    expect(pos.placement).toBe("bottom-start");
    expect(pos.top).toBe(800 - FLOATING_MARGIN - 500);
  });

  it("never leaves the left or right edge", () => {
    expect(floatingPosition(at(2, 100), MENU, VIEW, "bottom-end").left).toBe(FLOATING_MARGIN);
    expect(floatingPosition(at(960, 100), MENU, VIEW, "bottom-start").left).toBe(
      1000 - FLOATING_MARGIN - 200,
    );
    expect(floatingPosition(at(0, 100), { width: 80, height: 24 }, VIEW, "bottom").left).toBe(
      FLOATING_MARGIN,
    );
  });

  it("wider or taller than the viewport: pinned to the margin", () => {
    const huge = { width: 2000, height: 2000 };
    const pos = floatingPosition(at(500, 400), huge, VIEW, "bottom-start");
    expect(pos.left).toBe(FLOATING_MARGIN);
    expect(pos.top).toBe(FLOATING_MARGIN);
  });
});

describe("floatingSide (where the opening animation comes from)", () => {
  it("is the side the box ends up on, after flipping", () => {
    expect(floatingSide("bottom-start")).toBe("bottom");
    expect(floatingSide("bottom")).toBe("bottom");
    expect(floatingSide("top-end")).toBe("top");
    expect(floatingSide("top")).toBe("top");
    const flipped = floatingPosition(
      { left: 10, top: 590, width: 20, height: 20 },
      { width: 100, height: 200 },
      { width: 800, height: 620 },
      "bottom-start",
    );
    expect(floatingSide(flipped.placement)).toBe("top");
  });
});
