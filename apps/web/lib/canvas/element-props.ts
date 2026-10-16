import { getElementCenter } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { ERASE_PREVIEW_OPACITY } from "../theme";
import { TEXT_LINE_HEIGHT, fontSizeOf, fontStackOf } from "./fonts";

// Pure mapping from element data to Konva props (LLD 8.4). Konva nodes are derived from
// element data and never hold state.

export { TEXT_LINE_HEIGHT };

const DASH: Record<CanvasElement["strokeStyle"], number[] | undefined> = {
  solid: undefined,
  dashed: [8, 6],
  dotted: [2, 6],
};

const RADIANS_TO_DEGREES = 180 / Math.PI;

/** Not-yet-committed move distance (scene units) for elements being dragged. */
export interface MoveOffset {
  dx: number;
  dy: number;
}

/**
 * Group transform: placed at the box center with the offset at half the size, so Konva
 * rotates around the center. Children draw in local box coordinates (origin at x, y).
 * faded: marked by the eraser (preview), drawn at ERASE_PREVIEW_OPACITY of its opacity.
 */
export function groupProps(element: CanvasElement, offset?: MoveOffset, faded = false) {
  const center = getElementCenter(element);
  return {
    x: center.x + (offset?.dx ?? 0),
    y: center.y + (offset?.dy ?? 0),
    offsetX: element.width / 2,
    offsetY: element.height / 2,
    rotation: element.angle * RADIANS_TO_DEGREES,
    opacity: (element.opacity / 100) * (faded ? ERASE_PREVIEW_OPACITY : 1),
    listening: !element.locked,
  };
}

/** Stroke and fill. A transparent fill draws no fill, so only the outline is hit. */
export function strokeProps(element: CanvasElement) {
  return {
    stroke: element.strokeColor,
    strokeWidth: element.strokeWidth,
    fill: element.fillColor === "transparent" ? undefined : element.fillColor,
    dash: DASH[element.strokeStyle],
  };
}

type TextAlign = "left" | "center" | "right";

const TEXT_TYPES = ["rectangle", "diamond", "ellipse", "text", "arrow"] as const;
type TextElement = Extract<CanvasElement, { type: (typeof TEXT_TYPES)[number] }>;

/** Element types that carry text fields (LLD 3.1). */
export function hasTextFields(element: CanvasElement): element is TextElement {
  return (TEXT_TYPES as readonly string[]).includes(element.type);
}

/** Font props for text, shape text and arrow labels. Text uses the stroke color. */
export function textProps(element: CanvasElement, defaultAlign: TextAlign) {
  const text = hasTextFields(element) ? element : undefined;
  return {
    fontSize: fontSizeOf(text?.fontSize),
    fontFamily: fontStackOf(text?.fontFamily),
    fill: element.strokeColor,
    lineHeight: TEXT_LINE_HEIGHT,
    align: text?.textAlign ?? defaultAlign,
  };
}

/** Elements to draw, bottom to top: tombstones skipped, sorted by zIndex then id. */
export function visibleInZOrder(elements: ReadonlyMap<string, CanvasElement>): CanvasElement[] {
  const visible: CanvasElement[] = [];
  for (const element of elements.values()) if (!element.isDeleted) visible.push(element);
  return visible.sort((a, b) => a.zIndex - b.zIndex || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * React.memo comparison for element nodes. Every change bumps version and versionNonce,
 * and two clients can produce the same version with different nonces, so all three count.
 * The move offset counts too, so only the elements being dragged redraw on pointer move, and
 * so does hideText (the shape or arrow whose text is being edited in the textarea) and faded
 * (the eraser preview).
 */
export function elementNodePropsEqual(
  prev: { element: CanvasElement; offset?: MoveOffset; hideText?: boolean; faded?: boolean },
  next: { element: CanvasElement; offset?: MoveOffset; hideText?: boolean; faded?: boolean },
): boolean {
  return (
    prev.element.id === next.element.id &&
    prev.element.version === next.element.version &&
    prev.element.versionNonce === next.element.versionNonce &&
    (prev.offset?.dx ?? 0) === (next.offset?.dx ?? 0) &&
    (prev.offset?.dy ?? 0) === (next.offset?.dy ?? 0) &&
    !!prev.hideText === !!next.hideText &&
    !!prev.faded === !!next.faded
  );
}
