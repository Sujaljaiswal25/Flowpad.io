"use client";

import { getContainerTextBox } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { Text } from "react-konva";
import { textProps } from "../../../lib/canvas/element-props";

/** Text inside a rectangle, ellipse or diamond: centered in the shape's inner text box. */
export function ShapeText({ element, text }: { element: CanvasElement; text: string | undefined }) {
  if (!text) return null;
  const box = getContainerTextBox(element);
  return (
    <Text
      {...textProps(element, "center")}
      text={text}
      x={box.x}
      y={box.y}
      width={box.width}
      height={box.height}
      verticalAlign="middle"
      wrap="word"
      perfectDrawEnabled={false}
    />
  );
}
