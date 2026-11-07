import type { CanvasElement } from "./element.js";
import { fontSizeOf, fontStackOf } from "./fonts.js";
import { getContainerTextBox, getPolylineMidpoint } from "../geometry/geometry.js";

// Where shape text and arrow labels are drawn (LLD 8.7). Pure: text measurement is passed
// in, because common has no DOM (the web app measures with Konva, tests with fakeMeasure).

export interface MeasureInput {
  text: string;
  fontSize: number;
  /** A font stack from fonts.ts. */
  fontFamily: string;
  /** Word-wrap at this width (text inside a shape). Without it nothing wraps. */
  maxWidth?: number;
}

export interface TextSize {
  width: number;
  height: number;
}

export type MeasureText = (input: MeasureInput) => TextSize;

/**
 * The lines `text` is drawn as when word-wrapped at `maxWidth` (shape text). Same wrapping
 * as MeasureText with maxWidth, so the line count matches its height.
 */
export type WrapText = (
  text: string,
  fontSize: number,
  fontFamily: string,
  maxWidth: number,
) => string[];

/**
 * The font's ascent and descent above and below the alphabetic baseline (canvas
 * fontBoundingBoxAscent / Descent of "M", as Konva.Text uses to place each line).
 */
export type FontMetrics = (
  fontSize: number,
  fontFamily: string,
) => { ascent: number; descent: number };

/** A local rectangle inside the element's unrotated box (origin at x, y). */
export interface LocalRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const TEXT_TYPES = ["rectangle", "diamond", "ellipse", "text", "arrow"] as const;
type TextElement = Extract<CanvasElement, { type: (typeof TEXT_TYPES)[number] }>;

/** Element types that carry text fields (LLD 3.1). */
export function hasTextFields(element: CanvasElement): element is TextElement {
  return (TEXT_TYPES as readonly string[]).includes(element.type);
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
