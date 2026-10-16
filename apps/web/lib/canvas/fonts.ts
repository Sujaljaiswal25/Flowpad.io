import { DEFAULT_FONT_SIZE } from "@repo/common";

// The ONE place for font stacks and the text line height. Konva rendering, Konva text
// measurement (text-measure.ts), the text editing textarea and (later) the SVG export all use
// these exact strings, so measured and drawn text always use the same font.
//
// Only system fonts for now ("Inter" is used when installed). If web fonts are added, text
// must be re-measured after `document.fonts.ready`, otherwise sizes measured with the
// fallback font stay wrong (LLD 8.7).

export const FONT_STACKS = {
  sans: "Inter, system-ui, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  mono: "ui-monospace, 'Cascadia Code', Menlo, monospace",
} as const;

export const DEFAULT_FONT_STACK: string = FONT_STACKS.sans;

/** Line height as a multiple of the font size (Konva lineHeight and CSS line-height). */
export const TEXT_LINE_HEIGHT = 1.25;

/** The font stack an element's text is drawn with. */
export function fontStackOf(fontFamily: string | undefined): string {
  return fontFamily ?? DEFAULT_FONT_STACK;
}

/** The font size an element's text is drawn with. */
export function fontSizeOf(fontSize: number | undefined): number {
  return fontSize ?? DEFAULT_FONT_SIZE;
}
