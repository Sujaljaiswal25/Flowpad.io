"use client";

import type { CanvasElement } from "@repo/common";
import { useMemo } from "react";
import { Rect, Text } from "react-konva";
import { textProps } from "../../../lib/canvas/element-props";
import {
  ARROW_LABEL_PADDING as LABEL_PADDING,
  arrowLabelLayout,
} from "../../../lib/canvas/text-edit";
import { measureText } from "../../../lib/canvas/text-measure";
import { CANVAS_BACKGROUND } from "../../../lib/theme";

/** Arrow label centered on the arrow's midpoint, over a background that hides the line. */
export function ArrowLabel({
  element,
  text,
}: {
  element: Extract<CanvasElement, { type: "arrow" }>;
  text: string | undefined;
}) {
  const layout = useMemo(
    () => (text ? arrowLabelLayout(element, text, measureText) : null),
    [element, text],
  );
  if (!text || !layout) return null;

  return (
    <>
      <Rect
        x={layout.x - LABEL_PADDING}
        y={layout.y - LABEL_PADDING}
        width={layout.width + LABEL_PADDING * 2}
        height={layout.height + LABEL_PADDING * 2}
        fill={CANVAS_BACKGROUND}
        listening={false}
        perfectDrawEnabled={false}
      />
      <Text
        {...textProps(element, "center")}
        text={text}
        x={layout.x}
        y={layout.y}
        width={layout.width}
        listening={false}
        perfectDrawEnabled={false}
      />
    </>
  );
}
