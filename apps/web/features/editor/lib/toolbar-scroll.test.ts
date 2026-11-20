import { describe, expect, it } from "vitest";
import { scrollLeftToReveal } from "./toolbar-scroll";

// A 300 px wide scroll box (scrolled to `scrollLeft`) and an item of 44 px at `offsetLeft`.
const view = (scrollLeft: number) => ({ scrollLeft, clientWidth: 300 });
const item = (offsetLeft: number) => ({ offsetLeft, offsetWidth: 44 });

describe("scrollLeftToReveal", () => {
  it("leaves the scroll position alone when the item is fully visible", () => {
    expect(scrollLeftToReveal(view(0), item(100))).toBe(0);
    expect(scrollLeftToReveal(view(100), item(150))).toBe(100);
  });

  it("scrolls right just enough when the item is cut off on the right", () => {
    // Item spans 400..444, the box shows 0..300: scroll so the item's right edge (+ margin) fits.
    expect(scrollLeftToReveal(view(0), item(400), 8)).toBe(400 + 44 + 8 - 300);
  });

  it("scrolls left just enough when the item is cut off on the left", () => {
    expect(scrollLeftToReveal(view(200), item(150), 8)).toBe(150 - 8);
  });

  it("never returns a negative position", () => {
    expect(scrollLeftToReveal(view(10), item(2), 8)).toBe(0);
  });

  it("does nothing for a box that has no width yet", () => {
    expect(scrollLeftToReveal({ scrollLeft: 0, clientWidth: 0 }, item(500))).toBe(0);
  });
});
