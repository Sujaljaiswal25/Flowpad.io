import type { ResolvedTheme } from "./ui/lib/theme-cookie";

// Theme colors used from code (rule U1). UI chrome uses the CSS variables in
// styles/tokens.css; the Konva canvas cannot read CSS, so its colors live here. Element
// colors are data and are mapped only at draw time (features/editor/lib/theme-color.ts).

/** Background of PNG and SVG exports and thumbnails: always the LIGHT canvas (rule U3). */
export const EXPORT_BACKGROUND = "#ffffff";

/** JPEG has no alpha: transparent image pixels are drawn on this at insert. Data, never themed. */
export const JPEG_MATTE = "#ffffff";

/** Elements the eraser will delete are drawn at this fraction of their opacity (preview). */
export const ERASE_PREVIEW_OPACITY = 0.3;

export interface CanvasTheme {
  /** Same as --bg-canvas in tokens.css (theme.test.ts checks it). */
  canvasBackground: string;
  /** Same as --canvas-grid-dot in tokens.css (the CSS dot grid uses the token). */
  gridDot: string;
  /** Selection outlines and the selection box border. */
  selection: string;
  /** Fill of the selection box while dragging. */
  selectionBoxFill: string;
  /** Outline of the shape an arrow end will bind to. */
  bindingHighlight: string;
  /** Transformer border and anchors. */
  anchorFill: string;
  anchorStroke: string;
  /** Line and arrow endpoint handles. */
  handleFill: string;
  handleStroke: string;
  /** Opacity factor of elements the eraser will delete. */
  eraserPreviewOpacity: number;
  /** Outline around remote cursor arrows, so any user color stands out. */
  cursorOutline: string;
  /** This user's laser pointer trail (other users' trails use their presence color). */
  laser: string;
  /** Box behind arrow labels that hides the line (the canvas background). */
  arrowLabelBackground: string;
  /** An image that is still decoding or failed: a box with a thin outline. */
  imagePlaceholderFill: string;
  imagePlaceholderStroke: string;
}

const LIGHT: CanvasTheme = {
  canvasBackground: "#ffffff",
  gridDot: "#d0d4dc",
  selection: "#0f766e",
  selectionBoxFill: "rgba(15, 118, 110, 0.08)",
  bindingHighlight: "#0f766e",
  anchorFill: "#ffffff",
  anchorStroke: "#0f766e",
  handleFill: "#ffffff",
  handleStroke: "#0f766e",
  eraserPreviewOpacity: ERASE_PREVIEW_OPACITY,
  cursorOutline: "#ffffff",
  laser: "#e03131",
  arrowLabelBackground: "#ffffff",
  imagePlaceholderFill: "#f1f3f5",
  imagePlaceholderStroke: "#ced4da",
};

const DARK: CanvasTheme = {
  canvasBackground: "#121212",
  gridDot: "#34343a",
  selection: "#2dd4bf",
  selectionBoxFill: "rgba(45, 212, 191, 0.1)",
  bindingHighlight: "#2dd4bf",
  anchorFill: "#121212",
  anchorStroke: "#2dd4bf",
  handleFill: "#121212",
  handleStroke: "#2dd4bf",
  eraserPreviewOpacity: ERASE_PREVIEW_OPACITY,
  cursorOutline: "#121212",
  laser: "#ff6b6b",
  arrowLabelBackground: "#121212",
  imagePlaceholderFill: "#27272a",
  imagePlaceholderStroke: "#3f3f46",
};

/** Canvas chrome colors for the theme the canvas is drawn in (UI-PLAN 4.3). */
export function getCanvasTheme(theme: ResolvedTheme): CanvasTheme {
  return theme === "dark" ? DARK : LIGHT;
}
