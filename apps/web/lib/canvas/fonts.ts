// Font stacks and the text line height live in packages/common (fonts.ts), the ONE place
// for them: Konva rendering, text measurement, the textarea, PNG and SVG export all use the
// same strings. Re-exported here for the web app.

export {
  DEFAULT_FONT_STACK,
  FONT_STACKS,
  TEXT_LINE_HEIGHT,
  fontSizeOf,
  fontStackOf,
} from "@repo/common";
