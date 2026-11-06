import { MIN_FONT_SIZE } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { DEFAULT_STYLE } from "../store/editor-store";

// Resize and rotate with Konva's Transformer (LLD 8.5 item 5). On transformend each node's
// position, scale and rotation are turned back into element data, and the node's scale is
// reset to 1: Konva nodes never keep scale.

/** The smallest box (on screen) a resize may produce. */
export const MIN_TRANSFORM_SIZE_PX = 4;

const TWO_PI = Math.PI * 2;
const ANGLE_EPSILON = 1e-9;

/** A node's state after a transform. x, y is the node origin, which is the element center. */
export interface NodeTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  /** Degrees, as Konva reports it. */
  rotation: number;
}

/** Angle in [0, 2pi); values within 1e-9 of a full turn become 0. */
function normalizeAngle(radians: number): number {
  const angle = ((radians % TWO_PI) + TWO_PI) % TWO_PI;
  return angle < ANGLE_EPSILON || TWO_PI - angle < ANGLE_EPSILON ? 0 : angle;
}

/**
 * Element data for a node after a transform. Size = old size x scale; the node origin is the
 * new center (the Group's offset is half its size), so x, y = center - size / 2; angle comes
 * from the node rotation. Text scales its font size instead of stretching (uniform scale,
 * clamped to MIN_FONT_SIZE). Lines and arrows scale their points.
 */
export function elementFromNodeTransform(element: CanvasElement, t: NodeTransform): CanvasElement {
  let sx = Math.abs(t.scaleX);
  let sy = Math.abs(t.scaleY);
  const angle = normalizeAngle((t.rotation * Math.PI) / 180);

  if (element.type === "text") {
    const fontSize = element.fontSize ?? DEFAULT_STYLE.fontSize;
    const nextFont = Math.max(MIN_FONT_SIZE, fontSize * ((sx + sy) / 2));
    sx = sy = nextFont / fontSize;
    const width = element.width * sx;
    const height = element.height * sy;
    return {
      ...element,
      fontSize: nextFont,
      width,
      height,
      angle,
      x: t.x - width / 2,
      y: t.y - height / 2,
    };
  }

  const width = element.width * sx;
  const height = element.height * sy;
  const base = { width, height, angle, x: t.x - width / 2, y: t.y - height / 2 };

  if (element.type === "line" || element.type === "arrow" || element.type === "freedraw") {
    const points = element.points?.map(([px, py]) => [px * sx, py * sy] as [number, number]);
    return { ...element, ...base, ...(points ? { points } : {}) };
  }
  return { ...element, ...base };
}

function isRightAngle(radians: number): boolean {
  const quarter = Math.PI / 2;
  const rest = ((radians % quarter) + quarter) % quarter;
  return rest < 1e-6 || quarter - rest < 1e-6;
}

/**
 * True if a multi-selection must scale uniformly. Konva's multi-node Transformer box is
 * axis-aligned, so uneven scaling of an element whose angle is not a multiple of 90 degrees
 * would skew it (our data has no skew). Text and images in a multi-selection also scale
 * uniformly (text scales its font size; an image keeps its aspect ratio).
 */
export function needsUniformScale(elements: readonly CanvasElement[]): boolean {
  if (elements.length < 2) return false;
  return elements.some(
    (el) => el.type === "text" || el.type === "image" || !isRightAngle(el.angle),
  );
}

function isLinear(element: CanvasElement): boolean {
  return element.type === "line" || element.type === "arrow";
}

/**
 * Ids to attach to the Transformer. A single line or arrow uses endpoint handles instead;
 * in a multi-selection lines and arrows scale and rotate with the group.
 */
export function transformableIds(selected: readonly CanvasElement[]): string[] {
  if (selected.length === 1 && isLinear(selected[0] as CanvasElement)) return [];
  return selected.map((el) => el.id);
}

const ALL_ANCHORS = [
  "top-left",
  "top-center",
  "top-right",
  "middle-right",
  "middle-left",
  "bottom-left",
  "bottom-center",
  "bottom-right",
];
const CORNER_ANCHORS = ["top-left", "top-right", "bottom-left", "bottom-right"];

/**
 * keepRatio false means "ratio only while Shift is held" (Konva's default Shift behavior).
 * A single text or image element only gets corner anchors and always keeps its ratio.
 */
export function transformerSettings(selected: readonly CanvasElement[]): {
  keepRatio: boolean;
  enabledAnchors: string[];
} {
  const only = selected.length === 1 ? selected[0] : undefined;
  if (only?.type === "text" || only?.type === "image") {
    return { keepRatio: true, enabledAnchors: CORNER_ANCHORS };
  }
  return { keepRatio: needsUniformScale(selected), enabledAnchors: ALL_ANCHORS };
}

interface Box {
  width: number;
  height: number;
}

/**
 * Transformer boundBoxFunc: keeps the old box when a side would shrink below
 * MIN_TRANSFORM_SIZE_PX (screen pixels). A side that is already thinner (e.g. the zero
 * height of horizontal lines) may stay that way.
 */
export function limitBoxSize<T extends Box>(oldBox: T, newBox: T): T {
  const tooSmall = (next: number, old: number) =>
    Math.abs(next) < MIN_TRANSFORM_SIZE_PX && Math.abs(next) < Math.abs(old);
  if (tooSmall(newBox.width, oldBox.width) || tooSmall(newBox.height, oldBox.height)) return oldBox;
  return newBox;
}
