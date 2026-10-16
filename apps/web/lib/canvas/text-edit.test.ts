import { MAX_TEXT_LENGTH, createElement, localToScene } from "@repo/common";
import type { ElementOfType, Point } from "@repo/common";
import { describe, expect, it } from "vitest";
import { DEFAULT_STYLE } from "../store/editor-store";
import { TEXT_LINE_HEIGHT } from "./fonts";
import {
  CARET_SLACK_EM,
  applyTextEdit,
  arrowLabelLayout,
  canHoldText,
  fitTextElement,
  isBlankText,
  newTextElement,
  shapeTextLayout,
  textEditHit,
  textEditorKey,
  textOverlayLayout,
} from "./text-edit";
import { fakeMeasure } from "../test/fake-measure";

const LINE = 20 * TEXT_LINE_HEIGHT; // one line at the default font size

function text(input: Partial<ElementOfType<"text">> = {}): ElementOfType<"text"> {
  return createElement({
    type: "text",
    id: "t",
    x: 100,
    y: 100,
    width: 40,
    height: LINE,
    text: "abcd",
    fontSize: 20,
    ...input,
  });
}

const close = (a: Point, b: Point) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe("isBlankText", () => {
  it("empty and whitespace-only text is blank", () => {
    expect(isBlankText("")).toBe(true);
    expect(isBlankText("   \n\t ")).toBe(true);
    expect(isBlankText(" a ")).toBe(false);
  });
});

describe("canHoldText", () => {
  it("text, rectangle, diamond, ellipse and arrow can; line, freedraw and image cannot", () => {
    for (const type of ["text", "rectangle", "diamond", "ellipse", "arrow"] as const) {
      expect(canHoldText(createElement({ type }))).toBe(true);
    }
    for (const type of ["line", "freedraw", "image"] as const) {
      expect(canHoldText(createElement({ type }))).toBe(false);
    }
  });

  it("locked and deleted elements cannot be edited", () => {
    expect(canHoldText(createElement({ type: "rectangle", locked: true }))).toBe(false);
    expect(canHoldText(createElement({ type: "rectangle", isDeleted: true }))).toBe(false);
  });
});

describe("textEditHit (double-click and text tool)", () => {
  const box = createElement({ type: "rectangle", id: "box", x: 0, y: 0, width: 100, height: 60 });

  it("the inside of a transparent shape counts (unlike a normal click)", () => {
    expect(textEditHit([box], { x: 50, y: 30 }, 1)?.id).toBe("box");
  });

  it("works for the inside of an ellipse and a diamond, not their corners", () => {
    const ellipse = createElement({ type: "ellipse", id: "e", width: 100, height: 60 });
    const diamond = createElement({ type: "diamond", id: "d", width: 100, height: 60 });
    expect(textEditHit([ellipse], { x: 50, y: 30 }, 1)?.id).toBe("e");
    expect(textEditHit([ellipse], { x: 2, y: 2 }, 1)).toBeNull();
    expect(textEditHit([diamond], { x: 50, y: 30 }, 1)?.id).toBe("d");
    expect(textEditHit([diamond], { x: 5, y: 5 }, 1)).toBeNull();
  });

  it("returns the top-most hit, including elements that cannot hold text", () => {
    const line = createElement({
      type: "line",
      id: "line",
      x: 0,
      y: 30,
      width: 100,
      height: 0,
      points: [
        [0, 0],
        [100, 0],
      ],
      zIndex: 5,
    });
    expect(textEditHit([box, line], { x: 50, y: 30 }, 1)?.id).toBe("line");
  });

  it("skips locked elements and returns null on empty canvas", () => {
    expect(textEditHit([{ ...box, locked: true }], { x: 50, y: 30 }, 1)).toBeNull();
    expect(textEditHit([box], { x: 500, y: 500 }, 1)).toBeNull();
  });
});

describe("newTextElement", () => {
  it("is an empty text in the current style, its first line centered on the click", () => {
    const style = {
      ...DEFAULT_STYLE,
      fontSize: 28,
      strokeColor: "#e03131",
      textAlign: "center" as const,
    };
    const el = newTextElement({ x: 10, y: 50 }, style, [createElement({ type: "rectangle" })]);
    expect(el).toMatchObject({
      type: "text",
      text: "",
      x: 10,
      y: 50 - (28 * TEXT_LINE_HEIGHT) / 2,
      width: 0,
      height: 28 * TEXT_LINE_HEIGHT,
      fontSize: 28,
      fontFamily: style.fontFamily,
      textAlign: "center",
      strokeColor: "#e03131",
      version: 1,
      zIndex: 2,
    });
  });
});

describe("fitTextElement: the textAlign edge stays fixed", () => {
  const anchors = { left: 0, center: 0.5, right: 1 } as const;

  it.each([
    ["left", 100],
    ["center", 100 + 20 - 50],
    ["right", 100 + 40 - 100],
  ] as const)("at 0 degrees, %s align gives x = %d", (align, x) => {
    const fitted = fitTextElement(text({ textAlign: align }), "a".repeat(10), fakeMeasure);
    expect(fitted).toMatchObject({ width: 100, height: LINE, x, y: 100 });
  });

  for (const align of ["left", "center", "right"] as const) {
    for (const degrees of [0, 30, 90]) {
      it(`${align} align at ${degrees} degrees keeps its anchor in the scene`, () => {
        const before = text({ textAlign: align, angle: (degrees * Math.PI) / 180 });
        const after = fitTextElement(before, "line one\nand line two", fakeMeasure);
        const ax = anchors[align];
        expect(after.width).toBe(12 * 10);
        expect(after.height).toBe(2 * LINE);
        expect(after.angle).toBe(before.angle);
        // The top edge point at the alignment position, in scene coordinates.
        close(
          localToScene(after, { x: ax * after.width, y: 0 }),
          localToScene(before, { x: ax * before.width, y: 0 }),
        );
      });
    }
  }

  it("left is the default align for text elements", () => {
    const fitted = fitTextElement(text({ angle: Math.PI / 6 }), "abcdefgh", fakeMeasure);
    const before = text({ angle: Math.PI / 6 });
    close(localToScene(fitted, { x: 0, y: 0 }), localToScene(before, { x: 0, y: 0 }));
  });
});

describe("applyTextEdit", () => {
  it("resizes a text element to fit and keeps everything else", () => {
    const el = text();
    const result = applyTextEdit(el, "hello\nworld!", fakeMeasure);
    expect(result).toMatchObject({ text: "hello\nworld!", width: 60, height: 2 * LINE, x: 100 });
    expect(result?.version).toBe(el.version);
  });

  it("returns null when nothing changed", () => {
    expect(applyTextEdit(text(), "abcd", fakeMeasure)).toBeNull();
    const shape = createElement({ type: "rectangle", text: "hi" });
    expect(applyTextEdit(shape, "hi", fakeMeasure)).toBeNull();
    expect(applyTextEdit(createElement({ type: "ellipse" }), "  ", fakeMeasure)).toBeNull();
  });

  it("an emptied (or whitespace-only) text element is deleted", () => {
    expect(applyTextEdit(text(), "", fakeMeasure)).toMatchObject({ id: "t", isDeleted: true });
    expect(applyTextEdit(text(), " \n ", fakeMeasure)).toMatchObject({ isDeleted: true });
  });

  it("a shape keeps its size and position; emptied, it loses its text field", () => {
    const shape = createElement({ type: "diamond", x: 5, y: 6, width: 80, height: 40, text: "a" });
    const edited = applyTextEdit(shape, "a much longer text than fits", fakeMeasure);
    expect(edited).toMatchObject({ x: 5, y: 6, width: 80, height: 40 });
    expect(edited && "text" in edited && edited.text).toBe("a much longer text than fits");
    const emptied = applyTextEdit(shape, "   ", fakeMeasure);
    expect(emptied).not.toBeNull();
    expect(emptied && "text" in emptied).toBe(false);
    expect(emptied?.isDeleted).toBe(false);
  });

  it("an arrow keeps its points; emptied, it loses its label", () => {
    const arrow = createElement({
      type: "arrow",
      points: [
        [0, 0],
        [100, 0],
      ],
      width: 100,
      text: "old",
    });
    const edited = applyTextEdit(arrow, "label", fakeMeasure);
    expect(edited).toMatchObject({ text: "label", points: arrow.points, width: 100 });
    const emptied = applyTextEdit(arrow, "", fakeMeasure);
    expect(emptied && "text" in emptied).toBe(false);
  });

  it("caps the text at MAX_TEXT_LENGTH characters", () => {
    const shape = createElement({ type: "rectangle" });
    const edited = applyTextEdit(shape, "x".repeat(MAX_TEXT_LENGTH + 10), fakeMeasure);
    expect(edited && "text" in edited && edited.text?.length).toBe(MAX_TEXT_LENGTH);
  });
});

describe("textEditorKey", () => {
  const key = (input: Partial<Parameters<typeof textEditorKey>[0]>) =>
    textEditorKey({
      key: "",
      isComposing: false,
      keyCode: 0,
      ctrlKey: false,
      metaKey: false,
      ...input,
    });

  it("Escape and Ctrl/Cmd+Enter save; Enter alone inserts a newline", () => {
    expect(key({ key: "Escape" })).toBe("save");
    expect(key({ key: "Enter", ctrlKey: true })).toBe("save");
    expect(key({ key: "Enter", metaKey: true })).toBe("save");
    expect(key({ key: "Enter" })).toBeNull();
    expect(key({ key: "a" })).toBeNull();
  });

  it("ignores Enter and Escape while an IME composition is active", () => {
    expect(key({ key: "Escape", isComposing: true })).toBeNull();
    expect(key({ key: "Enter", ctrlKey: true, isComposing: true })).toBeNull();
    // Some browsers report the composition only through keyCode 229.
    expect(key({ key: "Escape", keyCode: 229 })).toBeNull();
  });
});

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

describe("textOverlayLayout (the textarea over the element)", () => {
  const viewport = { x: 30, y: 40, scale: 2 };

  // Room for the caret on the side away from the alignment edge (40 px font on screen).
  const slack = 40 * CARET_SLACK_EM;

  it("text element: its box through the viewport, font size times the zoom", () => {
    const layout = textOverlayLayout(
      text({ strokeColor: "#1971c2", opacity: 50 }),
      "abcd",
      viewport,
      fakeMeasure,
    );
    expect(layout).toMatchObject({
      left: 30 + 100 * 2,
      top: 40 + 100 * 2,
      width: 40 * 2 + slack,
      height: LINE * 2,
      fontSize: 40,
      lineHeight: TEXT_LINE_HEIGHT,
      color: "#1971c2",
      opacity: 0.5,
      textAlign: "left",
      background: false,
      wrap: false,
      rotation: 0,
      originX: 40,
      originY: LINE,
    });
  });

  it("grows with the live text, anchored like the commit", () => {
    const el = text({ textAlign: "right" });
    const layout = textOverlayLayout(el, "abcdefgh", viewport, fakeMeasure);
    expect(layout.width).toBe(80 * 2 + slack);
    expect(layout.left).toBe(30 + (100 + 40 - 80) * 2 - slack);
    // The rotation origin is still the text's center.
    expect(layout.originX).toBe(slack + 40 * 2);
  });

  it("shape: the wrapped text box, centered; rotation around the shape's center", () => {
    const rect = createElement({
      type: "rectangle",
      x: 10,
      y: 20,
      width: 116,
      height: 66,
      angle: Math.PI / 2,
    });
    const layout = textOverlayLayout(rect, "abc", viewport, fakeMeasure);
    expect(layout).toMatchObject({
      left: 30 + (10 + 8) * 2,
      top: 40 + (20 + 33 - LINE / 2) * 2,
      width: 100 * 2,
      height: LINE * 2,
      wrap: true,
      textAlign: "center",
      rotation: Math.PI / 2,
      // The shape's center relative to the textarea's top-left, on screen.
      originX: (58 - 8) * 2,
      originY: LINE,
    });
  });

  it("arrow: centered on the midpoint, on the canvas background", () => {
    const arrow = createElement({
      type: "arrow",
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      points: [
        [0, 0],
        [200, 100],
      ],
    });
    const layout = textOverlayLayout(arrow, "ab", { x: 0, y: 0, scale: 1 }, fakeMeasure);
    const half = (20 * CARET_SLACK_EM) / 2;
    expect(layout).toMatchObject({
      left: 100 - 10 - half,
      top: 50 - LINE / 2,
      width: 20 + 2 * half,
      height: LINE,
      background: true,
    });
  });

  it("empty text still has one line of height", () => {
    const layout = textOverlayLayout(text(), "", { x: 0, y: 0, scale: 1 }, fakeMeasure);
    expect(layout.height).toBe(LINE);
  });
});
