import { TEXT_LINE_HEIGHT } from "../canvas/fonts";
import type { MeasureText } from "../canvas/text-measure";

/**
 * Test stand-in for the Konva text measurement (Konva cannot measure in Node). Every
 * character is half the font size wide (0.6 for monospace stacks); word wrap is simulated
 * per character. At least one line high, like the real one.
 */
export const fakeMeasure: MeasureText = ({ text, fontSize, fontFamily, maxWidth }) => {
  const charWidth = fontSize * (fontFamily.includes("monospace") ? 0.6 : 0.5);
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
