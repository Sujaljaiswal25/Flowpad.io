"use client";

import type { Point } from "@repo/common";
import Konva from "konva";

/**
 * True when the pointer is over a Transformer anchor or an endpoint handle (the only
 * listening shapes in the interaction layer), or while any Transformer is transforming.
 * The select and draw tools ignore such pointerdown, pointermove and pointerup events so
 * Konva can handle them.
 */
export function isOverHandle(stage: Konva.Stage | null, containerPoint: Point): boolean {
  if (Konva.Transformer.isTransforming()) return true;
  const layer = stage?.findOne<Konva.Layer>(".interaction");
  if (!layer) return false;
  return layer.getIntersection(containerPoint) !== null;
}
