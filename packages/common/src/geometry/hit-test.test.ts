import { describe, expect, it } from "vitest";
import { createElement } from "../elements/element-factory.js";
import { pointInElement } from "./hit-test.js";

// strokeWidth 2 everywhere, so the outline band is tolerance + 1.
const T = 5;

describe("pointInElement: rectangle", () => {
  const transparent = createElement({ type: "rectangle", x: 0, y: 0, width: 100, height: 60 });
  const filled = { ...transparent, fillColor: "#a5d8ff" };
  const withText = { ...transparent, text: "Hi" };

  it("transparent: hits on the outline within the tolerance, not in the middle", () => {
    expect(pointInElement(transparent, { x: 0, y: 30 }, T)).toBe(true);
    expect(pointInElement(transparent, { x: 105.9, y: 30 }, T)).toBe(true);
    expect(pointInElement(transparent, { x: 50, y: 4 }, T)).toBe(true);
    expect(pointInElement(transparent, { x: 50, y: 30 }, T)).toBe(false);
    expect(pointInElement(transparent, { x: 107, y: 30 }, T)).toBe(false);
  });

  it("filled or holding text: the inside counts too", () => {
    expect(pointInElement(filled, { x: 50, y: 30 }, T)).toBe(true);
    expect(pointInElement(withText, { x: 50, y: 30 }, T)).toBe(true);
    expect(pointInElement({ ...transparent, text: "" }, { x: 50, y: 30 }, T)).toBe(false);
  });

  it("misses points far outside", () => {
    expect(pointInElement(filled, { x: 200, y: 30 }, T)).toBe(false);
    expect(pointInElement(filled, { x: -20, y: -20 }, T)).toBe(false);
  });

  it("works for a rotated rectangle", () => {
    // 100 x 60 at (0,0), center (50,30), rotated 90 degrees: now spans x 20..80, y -20..80.
    const rotated = { ...filled, angle: Math.PI / 2 };
    expect(pointInElement(rotated, { x: 50, y: -15 }, 0)).toBe(true);
    expect(pointInElement(rotated, { x: 5, y: 30 }, 0)).toBe(false);
    expect(pointInElement(rotated, { x: 95, y: 30 }, 0)).toBe(false);
  });
});

describe("pointInElement: ellipse", () => {
  const ellipse = createElement({ type: "ellipse", x: 0, y: 0, width: 200, height: 100 });

  it("transparent: hits near the outline only", () => {
    expect(pointInElement(ellipse, { x: 0, y: 50 }, T)).toBe(true);
    expect(pointInElement(ellipse, { x: 100, y: 3 }, T)).toBe(true);
    expect(pointInElement(ellipse, { x: 100, y: 50 }, T)).toBe(false);
  });

  it("measures the real distance along the long axis", () => {
    // 10 units right of the right end: outside the 6-unit band.
    expect(pointInElement(ellipse, { x: 210, y: 50 }, T)).toBe(false);
    expect(pointInElement(ellipse, { x: 205, y: 50 }, T)).toBe(true);
  });

  it("filled: the inside counts, the box corners do not", () => {
    const filled = { ...ellipse, fillColor: "#ffc9c9" };
    expect(pointInElement(filled, { x: 100, y: 50 }, T)).toBe(true);
    expect(pointInElement(filled, { x: 5, y: 5 }, T)).toBe(false);
  });
});

describe("pointInElement: diamond", () => {
  const diamond = createElement({
    type: "diamond",
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    fillColor: "#b2f2bb",
  });

  it("filled: inside the four edges, not in the box corners", () => {
    expect(pointInElement(diamond, { x: 50, y: 50 }, T)).toBe(true);
    expect(pointInElement(diamond, { x: 50, y: 2 }, T)).toBe(true);
    expect(pointInElement(diamond, { x: 8, y: 8 }, T)).toBe(false);
  });

  it("transparent: on an edge yes, in the middle no", () => {
    const transparent = { ...diamond, fillColor: "transparent" };
    expect(pointInElement(transparent, { x: 25, y: 25 }, T)).toBe(true);
    expect(pointInElement(transparent, { x: 50, y: 50 }, T)).toBe(false);
  });
});

describe("pointInElement: text", () => {
  it("hits anywhere in its box", () => {
    const text = createElement({
      type: "text",
      x: 10,
      y: 10,
      width: 80,
      height: 25,
      text: "Hello",
    });
    expect(pointInElement(text, { x: 50, y: 20 }, 0)).toBe(true);
    expect(pointInElement(text, { x: 95, y: 20 }, T)).toBe(true);
    expect(pointInElement(text, { x: 120, y: 20 }, T)).toBe(false);
  });
});

describe("pointInElement: image", () => {
  const image = createElement({ type: "image", x: 10, y: 10, width: 80, height: 40 });

  it("hits anywhere in its box, like a filled rectangle", () => {
    expect(pointInElement(image, { x: 50, y: 30 }, 0)).toBe(true);
    expect(pointInElement(image, { x: 95, y: 30 }, T)).toBe(true);
    expect(pointInElement(image, { x: 120, y: 30 }, T)).toBe(false);
  });

  it("is rotated around its center", () => {
    const rotated = { ...image, angle: Math.PI / 2 };
    // Rotated a quarter turn, the 80 x 40 box covers x 30..70 and y -10..70.
    expect(pointInElement(rotated, { x: 50, y: -5 }, 0)).toBe(true);
    expect(pointInElement(rotated, { x: 15, y: 30 }, 0)).toBe(false);
  });
});

describe("pointInElement: line and arrow", () => {
  const line = createElement({
    type: "line",
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    points: [
      [0, 0],
      [100, 0],
      [100, 100],
    ],
  });

  it("hits within tolerance + half the stroke of any segment", () => {
    expect(pointInElement(line, { x: 50, y: 5.9 }, T)).toBe(true);
    expect(pointInElement(line, { x: 94.5, y: 50 }, T)).toBe(true);
    expect(pointInElement(line, { x: 50, y: 7 }, T)).toBe(false);
    // Inside the corner of the L, but far from both segments.
    expect(pointInElement(line, { x: 50, y: 50 }, T)).toBe(false);
  });

  it("measures to the segment ends, not the infinite line", () => {
    expect(pointInElement(line, { x: -10, y: 0 }, T)).toBe(false);
    expect(pointInElement(line, { x: -5, y: 0 }, T)).toBe(true);
  });

  it("works for arrows and rotated lines", () => {
    const arrow = { ...line, type: "arrow" as const };
    expect(pointInElement(arrow, { x: 50, y: 0 }, T)).toBe(true);
    // Rotate 180 degrees around the center (50, 50): the top edge moves to y = 100.
    const rotated = { ...line, angle: Math.PI };
    expect(pointInElement(rotated, { x: 50, y: 100 }, T)).toBe(true);
    expect(pointInElement(rotated, { x: 50, y: 0 }, T)).toBe(false);
  });

  it("a line without points is never hit", () => {
    expect(pointInElement({ ...line, points: [] }, { x: 0, y: 0 }, T)).toBe(false);
  });
});
