import { describe, expect, it } from "vitest";
import { createElement } from "./element-factory.js";
import { fakeMeasure } from "../fake-measure.js";
import { TEXT_LINE_HEIGHT } from "./fonts.js";
import { arrowLabelLayout, shapeTextLayout } from "./text-layout.js";

const LINE = 20 * TEXT_LINE_HEIGHT; // one line at the default font size

describe("shapeTextLayout (overflowing text is centered, never clipped)", () => {
  const rect = createElement({ type: "rectangle", width: 116, height: 66 });

  it("wraps in the shape's text box and centers the block vertically", () => {
    // Text box: 100 x 50 (8 px padding). 10 chars of 10 px fit on one line.
    expect(shapeTextLayout(rect, "abcdefghij", fakeMeasure)).toEqual({
      x: 8,
      y: 33 - LINE / 2,
      width: 100,
      height: LINE,
    });
  });

  it("text taller than the shape overflows evenly above and below", () => {
    const layout = shapeTextLayout(rect, "a\nb\nc\nd", fakeMeasure);
    expect(layout.height).toBe(4 * LINE);
    expect(layout.y).toBe(33 - 2 * LINE);
    expect(layout.y).toBeLessThan(0);
  });
});

describe("arrowLabelLayout", () => {
  it("is centered on the arrow's midpoint", () => {
    const arrow = createElement({
      type: "arrow",
      width: 200,
      height: 0,
      points: [
        [0, 0],
        [200, 0],
      ],
    });
    expect(arrowLabelLayout(arrow, "abcd", fakeMeasure)).toEqual({
      x: 100 - 20,
      y: -LINE / 2,
      width: 40,
      height: LINE,
    });
  });
});
