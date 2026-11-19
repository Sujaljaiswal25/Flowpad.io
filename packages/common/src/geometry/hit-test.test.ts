import { describe, expect, it } from "vitest";
import { createElement } from "../elements/element-factory.js";
import { localToScene } from "./bounds.js";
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

describe("pointInElement: rounded rectangle (follows the drawn outline)", () => {
  // 200 x 100; a pill's radius is clamped to 50 (half the shorter side), like Konva.
  const pill = createElement({
    type: "rectangle",
    x: 0,
    y: 0,
    width: 200,
    height: 100,
    roundness: 10_000_000,
  });
  const filledPill = { ...pill, fillColor: "#a5d8ff" };
  // A point on the circle around the left corner center (50, 50), at 45 degrees, `r` from it.
  const onCorner = (r: number) => ({ x: 50 - r * Math.SQRT1_2, y: 50 - r * Math.SQRT1_2 });

  it("transparent: hits on the curve, which is far from the box edges", () => {
    // onCorner(50) is (14.6, 14.6): 14.6 from the box edges, so a box test misses it.
    expect(pointInElement(pill, onCorner(50), T)).toBe(true);
    expect(pointInElement(pill, onCorner(54), T)).toBe(true); // 4 outside, band 6
    expect(pointInElement(pill, onCorner(57), T)).toBe(false); // 7 outside
    expect(pointInElement(pill, onCorner(43), T)).toBe(false); // 7 inside
    expect(pointInElement(pill, { x: 100, y: 50 }, T)).toBe(false);
  });

  it("transparent: the empty box corner outside the curve does not hit", () => {
    expect(pointInElement(pill, { x: 3, y: 3 }, T)).toBe(false);
  });

  it("filled: the inside of the curve hits, the empty corner outside it does not", () => {
    expect(pointInElement(filledPill, { x: 100, y: 50 }, T)).toBe(true);
    expect(pointInElement(filledPill, onCorner(48), 0)).toBe(true);
    expect(pointInElement(filledPill, { x: 3, y: 3 }, T)).toBe(false);
    expect(pointInElement(filledPill, { x: 197, y: 97 }, T)).toBe(false);
  });

  it("holding text: the inside counts like a fill", () => {
    const withText = { ...pill, text: "Hi" };
    expect(pointInElement(withText, { x: 100, y: 50 }, T)).toBe(true);
    expect(pointInElement(withText, { x: 3, y: 3 }, T)).toBe(false);
  });

  it("the band grows with the stroke width", () => {
    const thick = { ...pill, strokeWidth: 6 }; // band T + 3 = 8
    expect(pointInElement(thick, onCorner(57), T)).toBe(true);
    expect(pointInElement(thick, onCorner(59), T)).toBe(false);
  });

  it("a fixed radius (12): the corner follows the arc", () => {
    const rounded = createElement({
      type: "rectangle",
      x: 0,
      y: 0,
      width: 100,
      height: 60,
      roundness: 12,
      fillColor: "#a5d8ff",
    });
    // (1, 1) is 3.6 outside the arc around (12, 12): inside the box, not the shape.
    expect(pointInElement(rounded, { x: 1, y: 1 }, 0)).toBe(false);
    expect(pointInElement(rounded, { x: 4, y: 4 }, 0)).toBe(true);
    expect(pointInElement(rounded, { x: 1, y: 1 }, T)).toBe(true); // within the outline band
    expect(pointInElement(rounded, { x: 50, y: 0 }, 0)).toBe(true); // straight side
  });

  it("rotated: the same local points hit or miss", () => {
    for (const angle of [Math.PI / 6, Math.PI / 2, 4]) {
      const rotated = { ...pill, angle };
      const rotatedFilled = { ...filledPill, angle };
      const scene = (p: { x: number; y: number }) => localToScene(rotated, p);
      expect(pointInElement(rotated, scene(onCorner(50)), T)).toBe(true);
      expect(pointInElement(rotated, scene({ x: 3, y: 3 }), T)).toBe(false);
      expect(pointInElement(rotated, scene({ x: 100, y: 50 }), T)).toBe(false);
      expect(pointInElement(rotatedFilled, scene(onCorner(48)), 0)).toBe(true);
      expect(pointInElement(rotatedFilled, scene({ x: 3, y: 3 }), T)).toBe(false);
    }
  });

  it("sharp rectangles (null or 0) keep the box corners", () => {
    for (const roundness of [null, 0]) {
      const sharp = { ...filledPill, roundness };
      expect(pointInElement(sharp, { x: 1, y: 1 }, 0)).toBe(true);
      expect(pointInElement({ ...sharp, fillColor: "transparent" }, { x: 3, y: 3 }, T)).toBe(true);
    }
  });

  it("only rectangles are rounded: text keeps its box", () => {
    const text = createElement({
      type: "text",
      x: 0,
      y: 0,
      width: 100,
      height: 60,
      text: "Hi",
      roundness: 30,
    });
    expect(pointInElement(text, { x: 1, y: 1 }, 0)).toBe(true);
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
