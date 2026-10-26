import type { FontMetrics, MeasureText, WrapText } from "@repo/common";
import Konva from "konva";
import { TEXT_LINE_HEIGHT } from "./fonts";

// The ONE place that measures text (LLD 8.7). It uses a Konva.Text, so measured sizes match
// what Konva draws exactly (same line height, same word wrap). Browser only: Konva measures
// with a canvas. Code that must run in Node (the store's unit tests) takes a MeasureText as a
// parameter instead of importing this.

export type { FontMetrics, MeasureInput, MeasureText, TextSize, WrapText } from "@repo/common";

// Two reusable probes: one never gets a width (auto width, no wrap), one wraps at a width.
let singleLine: Konva.Text | null = null;
let wrapping: Konva.Text | null = null;

/**
 * Width of the longest line and height of all lines (at least one line, so empty text and a
 * trailing empty line still have a height). With maxWidth: the wrapped size.
 */
export const measureText: MeasureText = ({ text, fontSize, fontFamily, maxWidth }) => {
  let probe: Konva.Text;
  if (maxWidth === undefined) {
    singleLine ??= new Konva.Text({ lineHeight: TEXT_LINE_HEIGHT, padding: 0, wrap: "none" });
    probe = singleLine;
  } else {
    wrapping ??= new Konva.Text({ lineHeight: TEXT_LINE_HEIGHT, padding: 0, wrap: "word" });
    probe = wrapping;
    probe.width(Math.max(1, maxWidth));
  }
  probe.setAttrs({ text, fontSize, fontFamily });
  const lines = Math.max(1, probe.textArr.length);
  return { width: probe.getTextWidth(), height: lines * fontSize * TEXT_LINE_HEIGHT };
};

/**
 * The lines Konva draws for `text` word-wrapped at `maxWidth` (shape text), from the same
 * probe as measureText, so the SVG export wraps exactly like the canvas.
 */
export const wrapText: WrapText = (text, fontSize, fontFamily, maxWidth) => {
  wrapping ??= new Konva.Text({ lineHeight: TEXT_LINE_HEIGHT, padding: 0, wrap: "word" });
  wrapping.width(Math.max(1, maxWidth));
  wrapping.setAttrs({ text, fontSize, fontFamily });
  return wrapping.textArr.map((line) => line.text);
};

const metricsCache = new Map<string, { ascent: number; descent: number }>();

/**
 * Ascent and descent of "M" in the font, exactly what Konva.Text uses to place each line's
 * baseline (Text#_sceneFunc, non-legacy rendering), so SVG text lands where Konva draws it.
 */
export const fontMetrics: FontMetrics = (fontSize, fontFamily) => {
  const key = `${fontSize}|${fontFamily}`;
  let metrics = metricsCache.get(key);
  if (!metrics) {
    singleLine ??= new Konva.Text({ lineHeight: TEXT_LINE_HEIGHT, padding: 0, wrap: "none" });
    singleLine.setAttrs({ fontSize, fontFamily });
    const size = singleLine.measureSize("M");
    metrics = { ascent: size.fontBoundingBoxAscent, descent: size.fontBoundingBoxDescent };
    metricsCache.set(key, metrics);
  }
  return metrics;
};
