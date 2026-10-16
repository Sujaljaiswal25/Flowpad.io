import Konva from "konva";
import { TEXT_LINE_HEIGHT } from "./fonts";

// The ONE place that measures text (LLD 8.7). It uses a Konva.Text, so measured sizes match
// what Konva draws exactly (same line height, same word wrap). Browser only: Konva measures
// with a canvas. Code that must run in Node (the store's unit tests) takes a MeasureText as a
// parameter instead of importing this.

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
