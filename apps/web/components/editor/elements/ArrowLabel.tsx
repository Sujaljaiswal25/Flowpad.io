"use client";

import { getPolylineMidpoint } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import Konva from "konva";
import { useMemo } from "react";
import { Rect, Text } from "react-konva";
import { textProps } from "../../../lib/canvas/element-props";
import { CANVAS_BACKGROUND } from "../../../lib/theme";

const LABEL_PADDING = 4;

/** Arrow label centered on the arrow's midpoint, over a background that hides the line. */
export function ArrowLabel({
  element,
  text,
  points,
}: {
  element: CanvasElement;
  text: string | undefined;
  points: readonly (readonly [number, number])[];
}) {
  const font = textProps(element, "center");
  const size = useMemo(() => {
    if (!text) return null;
    const probe = new Konva.Text({
      text,
      fontSize: font.fontSize,
      fontFamily: font.fontFamily,
      lineHeight: font.lineHeight,
    });
    const measured = { width: probe.width(), height: probe.height() };
    probe.destroy();
    return measured;
  }, [text, font.fontSize, font.fontFamily, font.lineHeight]);

  const midpoint = getPolylineMidpoint(points);
  if (!text || !size || !midpoint) return null;
  const x = midpoint.x - size.width / 2;
  const y = midpoint.y - size.height / 2;

  return (
    <>
      <Rect
        x={x - LABEL_PADDING}
        y={y - LABEL_PADDING}
        width={size.width + LABEL_PADDING * 2}
        height={size.height + LABEL_PADDING * 2}
        fill={CANVAS_BACKGROUND}
        listening={false}
        perfectDrawEnabled={false}
      />
      <Text {...font} text={text} x={x} y={y} perfectDrawEnabled={false} />
    </>
  );
}
