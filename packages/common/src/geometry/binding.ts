import { localToScene } from "./bounds.js";
import { MIN_DRAW_SIZE_PX } from "../editing/draw.js";
import type { Binding, CanvasElement } from "../elements/element.js";
import { getDiamondPoints } from "./geometry.js";
import { sceneToLocal } from "./hit-test.js";
import { linearPointsInScene, withScenePoints } from "../editing/linear-edit.js";
import type { Point } from "./viewport.js";

// Arrow binding (LLD 8.6, PRD ED-13). An arrow end bound to a shape stores
// { elementId, anchor }: the anchor is a point on the shape's outline, normalized to its
// unrotated box (0..1 on each axis), so it follows the shape when it moves, resizes or
// rotates. Pure; distances are in scene units.

/** An endpoint released within this many screen pixels of a shape outline binds to it. */
export const BINDING_DISTANCE_PX = 10;

export type BindableElement = Extract<CanvasElement, { type: "rectangle" | "ellipse" | "diamond" }>;
type ArrowElement = Extract<CanvasElement, { type: "arrow" }>;

/** Shapes an arrow end can bind to: live, unlocked rectangles, ellipses and diamonds. */
export function isBindable(element: CanvasElement): element is BindableElement {
  return (
    (element.type === "rectangle" || element.type === "ellipse" || element.type === "diamond") &&
    !element.locked &&
    !element.isDeleted
  );
}

function closestOnSegment(p: Point, a: Point, b: Point): Point {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lengthSq = abx * abx + aby * aby;
  const t =
    lengthSq === 0
      ? 0
      : Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lengthSq));
  return { x: a.x + t * abx, y: a.y + t * aby };
}

/**
 * Rectangle with corner radius r (r = 0: sharp corners), local frame. A rounded rectangle is
 * the inner rectangle [r, w - r] x [r, h - r] grown by r, so outside the inner rectangle the
 * nearest outline point is r away from the nearest inner point; inside it, a straight side.
 */
function nearestOnRoundedRect(p: Point, w: number, h: number, r: number): Point {
  const q = {
    x: Math.max(r, Math.min(w - r, p.x)),
    y: Math.max(r, Math.min(h - r, p.y)),
  };
  const dx = p.x - q.x;
  const dy = p.y - q.y;
  const length = Math.hypot(dx, dy);
  if (length > 0) return { x: q.x + (dx / length) * r, y: q.y + (dy / length) * r };
  // Inside the inner rectangle: the nearest straight side.
  const sides = [
    { d: p.x, point: { x: 0, y: p.y } },
    { d: w - p.x, point: { x: w, y: p.y } },
    { d: p.y, point: { x: p.x, y: 0 } },
    { d: h - p.y, point: { x: p.x, y: h } },
  ];
  return sides.reduce((best, side) => (side.d < best.d ? side : best)).point;
}

/**
 * Nearest point on an ellipse with semi-axes a, b centered at the origin. Works in the first
 * quadrant and iterates on the normal direction (converges for any point, inside or out).
 */
function nearestOnEllipse(p: Point, a: number, b: number): Point {
  if (a <= 0 || b <= 0) return closestOnSegment(p, { x: -a, y: -b }, { x: a, y: b });
  const px = Math.abs(p.x);
  const py = Math.abs(p.y);
  let tx = Math.SQRT1_2;
  let ty = Math.SQRT1_2;
  for (let i = 0; i < 12; i++) {
    const x = a * tx;
    const y = b * ty;
    const ex = ((a * a - b * b) * tx ** 3) / a;
    const ey = ((b * b - a * a) * ty ** 3) / b;
    const r = Math.hypot(x - ex, y - ey);
    const q = Math.hypot(px - ex, py - ey);
    // At the center of curvature the direction is undefined: keep the current estimate.
    if (q === 0) break;
    tx = Math.min(1, Math.max(0, ((px - ex) * r) / q + ex) / a);
    ty = Math.min(1, Math.max(0, ((py - ey) * r) / q + ey) / b);
    const t = Math.hypot(tx, ty);
    tx /= t;
    ty /= t;
  }
  return { x: Math.sign(p.x || 1) * a * tx, y: Math.sign(p.y || 1) * b * ty };
}

function nearestLocal(element: BindableElement, p: Point): Point {
  const { width: w, height: h } = element;
  if (element.type === "ellipse") {
    const onEllipse = nearestOnEllipse({ x: p.x - w / 2, y: p.y - h / 2 }, w / 2, h / 2);
    return { x: onEllipse.x + w / 2, y: onEllipse.y + h / 2 };
  }
  if (element.type === "diamond") {
    const corners = getDiamondPoints(element);
    let best = corners[0];
    let bestDistance = Infinity;
    for (let i = 0; i < 4; i++) {
      const point = closestOnSegment(p, corners[i]!, corners[(i + 1) % 4]!);
      const distance = Math.hypot(p.x - point.x, p.y - point.y);
      if (distance < bestDistance) {
        best = point;
        bestDistance = distance;
      }
    }
    return best;
  }
  // Konva clamps the corner radius to half the shorter side; so do we.
  const radius = Math.max(0, Math.min(element.roundness ?? 0, w / 2, h / 2));
  return nearestOnRoundedRect(p, w, h, radius);
}

/**
 * The point on the shape's outline nearest to `point` (scene), and its distance. Rotation
 * is handled by working in the shape's unrotated frame. Rounded rectangles follow their
 * rounded corners.
 */
export function nearestOutlinePoint(
  element: BindableElement,
  point: Point,
): { point: Point; distance: number } {
  const local = sceneToLocal(element, point);
  const nearest = nearestLocal(element, local);
  return {
    point: localToScene(element, nearest),
    distance: Math.hypot(local.x - nearest.x, local.y - nearest.y),
  };
}

/** The scene point of a normalized anchor (0..1 in the element's box), rotation included. */
export function getAnchorPoint(element: CanvasElement, anchor: readonly [number, number]): Point {
  return localToScene(element, { x: anchor[0] * element.width, y: anchor[1] * element.height });
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** The binding for `point`: the nearest outline point, normalized to the box (0.5 on a zero side). */
export function bindingFromPoint(element: BindableElement, point: Point): Binding {
  const local = nearestLocal(element, sceneToLocal(element, point));
  const { width: w, height: h } = element;
  return {
    elementId: element.id,
    anchor: [w > 0 ? clamp01(local.x / w) : 0.5, h > 0 ? clamp01(local.y / h) : 0.5],
  };
}

export interface BindingTarget {
  binding: Binding;
  /** Where the arrow end goes: the anchor's scene point, on the outline. */
  point: Point;
  distance: number;
}

/**
 * The shape whose outline is within BINDING_DISTANCE_PX screen pixels (divided by `scale`)
 * of `point`. The nearest outline wins; on a tie the top-most (`elements` is bottom to top).
 * A point deep inside a large shape, far from its outline, binds to nothing.
 */
export function findBindingTarget(
  elements: Iterable<CanvasElement>,
  point: Point,
  scale: number,
): BindingTarget | null {
  const maxDistance = BINDING_DISTANCE_PX / scale;
  let best: { element: BindableElement; distance: number } | null = null;
  for (const element of elements) {
    if (!isBindable(element)) continue;
    const { distance } = nearestOutlinePoint(element, point);
    if (distance <= maxDistance && (!best || distance <= best.distance))
      best = { element, distance };
  }
  if (!best) return null;
  const binding = bindingFromPoint(best.element, point);
  return { binding, point: getAnchorPoint(best.element, binding.anchor), distance: best.distance };
}

/**
 * The binding target for the arrow end being dragged, unless it would put both ends of the
 * arrow on the same shape at the same point (closer than MIN_DRAW_SIZE_PX on screen).
 */
export function endpointBinding(
  elements: Iterable<CanvasElement>,
  point: Point,
  scale: number,
  otherEnd: { binding: Binding | null | undefined; point: Point } | null,
): BindingTarget | null {
  const target = findBindingTarget(elements, point, scale);
  if (!target || !otherEnd?.binding) return target;
  const samePoint =
    Math.hypot(target.point.x - otherEnd.point.x, target.point.y - otherEnd.point.y) <
    MIN_DRAW_SIZE_PX / scale;
  return otherEnd.binding.elementId === target.binding.elementId && samePoint ? null : target;
}

const EPSILON = 1e-6;

function samePoints(a: readonly Point[], b: readonly Point[]): boolean {
  return (
    a.length === b.length &&
    a.every((p, i) => Math.abs(p.x - b[i]!.x) < EPSILON && Math.abs(p.y - b[i]!.y) < EPSILON)
  );
}

/**
 * Arrows that must change because shapes in `changedIds` changed (or the arrows themselves
 * are in it), in ONE pass over the elements. A bound end moves to its anchor's scene point
 * (the box is rebuilt from the points, rotation folded in); a binding to a deleted shape is
 * cleared and the arrow stays put; a binding to a shape not in the scene is left alone.
 * Locked arrows follow too. Returns copies with unchanged versions (commit bumps them), only
 * for arrows that actually change.
 */
export function recomputeBoundArrows(
  allElements: ReadonlyMap<string, CanvasElement>,
  changedIds: Iterable<string>,
): ArrowElement[] {
  const changed =
    changedIds instanceof Set ? (changedIds as ReadonlySet<string>) : new Set(changedIds);
  const result: ArrowElement[] = [];
  for (const element of allElements.values()) {
    if (element.type !== "arrow" || element.isDeleted) continue;
    const { startBinding, endBinding } = element;
    const arrowChanged = changed.has(element.id);
    const touches = (binding: Binding | null | undefined) =>
      !!binding && (arrowChanged || changed.has(binding.elementId));
    if (!touches(startBinding) && !touches(endBinding)) continue;

    let next: ArrowElement = element;
    const before = linearPointsInScene(element);
    const points = [...before];
    const ends = [
      { binding: startBinding, index: 0, field: "startBinding" as const },
      { binding: endBinding, index: points.length - 1, field: "endBinding" as const },
    ];
    for (const { binding, index, field } of ends) {
      if (!binding || !touches(binding) || index < 0) continue;
      const target = allElements.get(binding.elementId);
      if (!target) continue; // Not in the scene (yet): leave it alone.
      if (target.isDeleted) next = { ...next, [field]: null };
      else points[index] = getAnchorPoint(target, binding.anchor);
    }
    if (!samePoints(points, before)) next = withScenePoints(next, points);
    if (next !== element) result.push(next);
  }
  return result;
}

/**
 * Moving an arrow clears each binding whose shape does not move with it (an arrow moved by
 * itself loses both). Other elements are returned as they are.
 */
export function unbindMovedArrows<T extends CanvasElement>(
  elements: readonly T[],
  movedIds: ReadonlySet<string>,
): T[] {
  return elements.map((element) => {
    if (element.type !== "arrow") return element;
    const keep = (binding: Binding | null | undefined) =>
      binding && movedIds.has(binding.elementId) ? binding : null;
    const startBinding = keep(element.startBinding);
    const endBinding = keep(element.endBinding);
    if (
      startBinding === (element.startBinding ?? null) &&
      endBinding === (element.endBinding ?? null)
    ) {
      return element;
    }
    return { ...element, startBinding, endBinding };
  });
}

/** Ids of live arrows bound to any of `ids`, except arrows that are in `ids` themselves. */
export function arrowsBoundTo(
  elements: Iterable<CanvasElement>,
  ids: ReadonlySet<string>,
): string[] {
  const result: string[] = [];
  for (const element of elements) {
    if (element.type !== "arrow" || element.isDeleted || ids.has(element.id)) continue;
    const { startBinding, endBinding } = element;
    if (
      (startBinding && ids.has(startBinding.elementId)) ||
      (endBinding && ids.has(endBinding.elementId))
    ) {
      result.push(element.id);
    }
  }
  return result;
}
