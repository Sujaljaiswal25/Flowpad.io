import { localToScene } from "../geometry/bounds.js";
import type { CanvasElement } from "../elements/element.js";
import type { Point } from "../geometry/viewport.js";

// Editing the points of lines and arrows with endpoint handles (LLD 8.5 item 5).

type LinearElement = Extract<CanvasElement, { type: "line" | "arrow" | "freedraw" }>;

/** Every point of the element in scene coordinates (rotation applied). */
export function linearPointsInScene(element: LinearElement): Point[] {
  return (element.points ?? []).map(([x, y]) => localToScene(element, { x, y }));
}

/**
 * The element with its points at these scene positions: the rotation is folded into the
 * points (angle becomes 0) and the box is rebuilt as the points' bounding box with points
 * relative to it.
 */
export function withScenePoints<T extends LinearElement>(element: T, scene: readonly Point[]): T {
  const xs = scene.map((p) => p.x);
  const ys = scene.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    ...element,
    x,
    y,
    width: Math.max(...xs) - x,
    height: Math.max(...ys) - y,
    angle: 0,
    points: scene.map((p) => [p.x - x, p.y - y] as [number, number]),
  };
}

/**
 * The element with point `index` moved to `scenePoint`. The other points stay where they
 * are on screen (see withScenePoints).
 */
export function moveLinearPoint<T extends LinearElement>(
  element: T,
  index: number,
  scenePoint: Point,
): T {
  const scene = linearPointsInScene(element);
  scene[index] = scenePoint;
  return withScenePoints(element, scene);
}
