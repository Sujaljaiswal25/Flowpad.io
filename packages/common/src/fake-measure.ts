import { TEXT_LINE_HEIGHT } from "./elements/fonts.js";
import type { FontMetrics, MeasureText, WrapText } from "./elements/text-layout.js";

const charWidthOf = (fontSize: number, fontFamily: string) =>
  fontSize * (fontFamily.includes("monospace") ? 0.6 : 0.5);

/**
 * Test stand-in for the Konva text measurement (Konva cannot measure in Node). Every
 * character is half the font size wide (0.6 for monospace stacks); word wrap is simulated
 * per character. At least one line high, like the real one.
 */
export const fakeMeasure: MeasureText = ({ text, fontSize, fontFamily, maxWidth }) => {
  const charWidth = charWidthOf(fontSize, fontFamily);
  let lines = 0;
  let width = 0;
  for (const line of text.split("\n")) {
    const lineWidth = line.length * charWidth;
    if (maxWidth !== undefined && lineWidth > maxWidth) {
      lines += Math.ceil(lineWidth / maxWidth);
      width = Math.max(width, maxWidth);
    } else {
      lines += 1;
      width = Math.max(width, lineWidth);
    }
  }
  return { width, height: Math.max(1, lines) * fontSize * TEXT_LINE_HEIGHT };
};

/** Test stand-in for real font metrics: ascent 0.8 and descent 0.2 of the font size. */
export const fakeFontMetrics: FontMetrics = (fontSize) => ({
  ascent: fontSize * 0.8,
  descent: fontSize * 0.2,
});

/**
 * Test stand-in for the Konva line wrapping, consistent with fakeMeasure: a line wider than
 * maxWidth is split into ceil(width / maxWidth) nearly equal pieces.
 */
export const fakeWrapText: WrapText = (text, fontSize, fontFamily, maxWidth) => {
  const charWidth = charWidthOf(fontSize, fontFamily);
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    const width = line.length * charWidth;
    if (width <= maxWidth) {
      lines.push(line);
      continue;
    }
    const pieces = Math.ceil(width / maxWidth);
    for (let i = 0; i < pieces; i++) {
      const from = Math.round((i * line.length) / pieces);
      const to = Math.round(((i + 1) * line.length) / pieces);
      lines.push(line.slice(from, to));
    }
  }
  return lines;
};
