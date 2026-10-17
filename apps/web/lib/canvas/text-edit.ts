import {
  MAX_TEXT_LENGTH,
  createElement,
  getContainerTextBox,
  getPolylineMidpoint,
  sceneToScreen,
} from "@repo/common";
import type { CanvasElement, ElementOfType, Point, Viewport } from "@repo/common";
import type { CurrentStyle } from "../store/editor-store";
import { hasTextFields } from "./element-props";
import { TEXT_LINE_HEIGHT, fontSizeOf, fontStackOf } from "./fonts";
import { topmostHit } from "./selection";
import type { MeasureText } from "./text-measure";

// Text editing (LLD 8.7, PRD ED-14): which element a double-click edits, what a finished
// edit commits, and where the editing textarea goes. Pure: measurement is passed in.

type TextElement = ElementOfType<"text">;
type TextHolder = Extract<
  CanvasElement,
  { type: "text" | "rectangle" | "diamond" | "ellipse" | "arrow" }
>;
type TextAlign = "left" | "center" | "right";

/** A local rectangle inside the element's unrotated box (origin at x, y). */
export interface LocalRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Room for the caret in the textarea, in font sizes, on the side away from the align edge. */
export const CARET_SLACK_EM = 0.5;

const ALIGN_FRACTION: Record<TextAlign, number> = { left: 0, center: 0.5, right: 1 };

/** Empty and whitespace-only text counts as no text. */
export function isBlankText(text: string): boolean {
  return text.trim() === "";
}

/** Text elements, shapes (text inside) and arrows (label), when not locked or deleted. */
export function canHoldText(element: CanvasElement): element is TextHolder {
  return hasTextFields(element) && !element.locked && !element.isDeleted;
}

/**
 * The element a double-click (or a text tool click) at `point` targets: the top-most hit,
 * where the inside of a rectangle, ellipse or diamond counts even when it is transparent.
 * May be an element that cannot hold text (a line): then nothing happens.
 */
export function textEditHit(
  ordered: readonly CanvasElement[],
  point: Point,
  scale: number,
): CanvasElement | null {
  // A filled copy of each shape makes its inside hittable; everything else is unchanged.
  const filled = ordered.map((el) =>
    el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond"
      ? { ...el, fillColor: "#000" }
      : el,
  );
  const id = topmostHit(filled, point, scale);
  return id === null ? null : (ordered.find((el) => el.id === id) ?? null);
}

/** A new empty text in the current style; its first line is vertically centered on `point`. */
export function newTextElement(
  point: Point,
  style: CurrentStyle,
  existing: Iterable<CanvasElement>,
): TextElement {
  const lineHeight = style.fontSize * TEXT_LINE_HEIGHT;
  return createElement(
    {
      type: "text",
      x: point.x,
      y: point.y - lineHeight / 2,
      width: 0,
      height: lineHeight,
      text: "",
      fontSize: style.fontSize,
      fontFamily: style.fontFamily,
      textAlign: style.textAlign,
      strokeColor: style.strokeColor,
      opacity: style.opacity,
    },
    existing,
  );
}

function rotate(p: Point, angle: number): Point {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
}

/**
 * A text element resized to fit `text`. The point on the top edge at the textAlign position
 * (left edge, center, right edge) stays where it is in the scene, also when rotated.
 */
export function fitTextElement(
  element: TextElement,
  text: string,
  measure: MeasureText,
): TextElement {
  const size = measure({
    text,
    fontSize: fontSizeOf(element.fontSize),
    fontFamily: fontStackOf(element.fontFamily),
  });
  const a = ALIGN_FRACTION[element.textAlign ?? "left"];
  const { x, y, width: w0, height: h0, angle } = element;
  const offsetBefore = rotate({ x: a * w0 - w0 / 2, y: -h0 / 2 }, angle);
  const anchor = { x: x + w0 / 2 + offsetBefore.x, y: y + h0 / 2 + offsetBefore.y };
  const { width, height } = size;
  const offsetAfter = rotate({ x: a * width - width / 2, y: -height / 2 }, angle);
  return {
    ...element,
    text,
    width,
    height,
    x: anchor.x - offsetAfter.x - width / 2,
    y: anchor.y - offsetAfter.y - height / 2,
  };
}

/**
 * What finishing an edit commits, or null when nothing changes. Text is capped at
 * MAX_TEXT_LENGTH. Blank text deletes a text element and removes the text of a shape or
 * arrow. A text element is resized to fit; a shape keeps its size (the text wraps inside).
 */
export function applyTextEdit(
  element: TextHolder,
  rawText: string,
  measure: MeasureText,
): CanvasElement | null {
  const text = rawText.slice(0, MAX_TEXT_LENGTH);
  if (isBlankText(text)) {
    if (element.type === "text") return { ...element, isDeleted: true };
    if (element.text === undefined) return null;
    const rest: Partial<TextHolder> = { ...element };
    delete rest.text;
    return rest as CanvasElement;
  }
  if (text === element.text) return null;
  if (element.type === "text") return fitTextElement(element, text, measure);
  return { ...element, text };
}

/** Where shape text is drawn: wrapped in the shape's text box, centered vertically. */
export function shapeTextLayout(
  element: CanvasElement,
  text: string,
  measure: MeasureText,
): LocalRect {
  const box = getContainerTextBox(element);
  const fontSize = fontSizeOf(hasTextFields(element) ? element.fontSize : undefined);
  const { height } = measure({
    text,
    fontSize,
    fontFamily: fontStackOf(hasTextFields(element) ? element.fontFamily : undefined),
    maxWidth: box.width,
  });
  // Text taller than the shape overflows evenly above and below; it is never clipped.
  return { x: box.x, y: element.height / 2 - height / 2, width: box.width, height };
}

/** Background padding around an arrow label (it hides the line under the text). */
export const ARROW_LABEL_PADDING = 4;

/** Where an arrow label is drawn: centered on the arrow's midpoint. */
export function arrowLabelLayout(
  element: Extract<CanvasElement, { type: "arrow" }>,
  text: string,
  measure: MeasureText,
): LocalRect {
  const { width, height } = measure({
    text,
    fontSize: fontSizeOf(element.fontSize),
    fontFamily: fontStackOf(element.fontFamily),
  });
  const mid = getPolylineMidpoint(element.points ?? []) ?? {
    x: element.width / 2,
    y: element.height / 2,
  };
  return { x: mid.x - width / 2, y: mid.y - height / 2, width, height };
}

/** CSS for the editing textarea, in container-relative screen pixels. */
export interface TextOverlayLayout {
  /** Unrotated box; the rotation is applied around (originX, originY) inside it. */
  left: number;
  top: number;
  width: number;
  height: number;
  rotation: number;
  originX: number;
  originY: number;
  /** Font size times the zoom. */
  fontSize: number;
  fontFamily: string;
  lineHeight: number;
  color: string;
  opacity: number;
  textAlign: TextAlign;
  /** Shape text wraps at the box width; text elements and labels never wrap. */
  wrap: boolean;
  /** Arrow labels sit on the canvas background, which hides the line under them. */
  background: boolean;
}

/** The textarea over `element` while `text` is typed: same box, font and rotation as Konva. */
export function textOverlayLayout(
  element: TextHolder,
  text: string,
  viewport: Viewport,
  measure: MeasureText,
): TextOverlayLayout {
  let frame: CanvasElement = element;
  let rect: LocalRect;
  let wrap = false;
  let align: TextAlign = element.textAlign ?? "center";
  if (element.type === "text") {
    // Grows while typing, anchored exactly like the commit.
    frame = fitTextElement(element, text, measure);
    rect = { x: 0, y: 0, width: frame.width, height: frame.height };
    align = element.textAlign ?? "left";
  } else if (element.type === "arrow") {
    rect = arrowLabelLayout(element, text, measure);
  } else {
    rect = shapeTextLayout(element, text, measure);
    wrap = true;
  }

  const { scale } = viewport;
  const fontSize = fontSizeOf(element.fontSize) * scale;
  // Room for the caret (and sub-pixel differences) where the text grows, so it never scrolls.
  const slack = wrap ? 0 : fontSize * CARET_SLACK_EM;
  const slackBefore = slack * ALIGN_FRACTION[element.type === "arrow" ? "center" : align];
  const topLeft = sceneToScreen({ x: frame.x + rect.x, y: frame.y + rect.y }, viewport);
  return {
    left: topLeft.x - slackBefore,
    top: topLeft.y,
    width: rect.width * scale + slack,
    height: rect.height * scale,
    rotation: frame.angle,
    originX: (frame.width / 2 - rect.x) * scale + slackBefore,
    originY: (frame.height / 2 - rect.y) * scale,
    fontSize,
    fontFamily: fontStackOf(element.fontFamily),
    lineHeight: TEXT_LINE_HEIGHT,
    color: element.strokeColor,
    opacity: element.opacity / 100,
    textAlign: align,
    wrap,
    background: element.type === "arrow",
  };
}

/** What a key does in the textarea. Enter alone inserts a newline (the default). */
export function textEditorKey(event: {
  key: string;
  isComposing: boolean;
  keyCode: number;
  ctrlKey: boolean;
  metaKey: boolean;
}): "save" | null {
  // During IME composition Enter and Escape belong to the input method.
  if (event.isComposing || event.keyCode === 229) return null;
  if (event.key === "Escape") return "save";
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) return "save";
  return null;
}
