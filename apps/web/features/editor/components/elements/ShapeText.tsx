"use client";

import type { CanvasElement } from "@repo/common";
import { useMemo } from "react";
import { Text } from "react-konva";
import type { ResolvedTheme } from "@/shared/ui/lib/theme-cookie";
import { textProps } from "../../lib/element-props";
import { shapeTextLayout } from "../../lib/text-edit";
import { measureText } from "../../lib/text-measure";

/**
 * Text inside a rectangle, ellipse or diamond: wrapped in the shape's inner text box and
 * centered vertically. Text taller than the shape overflows above and below; it is never
 * clipped (no fixed height: Konva would drop the lines that do not fit).
 */
export function ShapeText({
  element,
  theme,
  text,
}: {
  element: CanvasElement;
  theme: ResolvedTheme;
  text: string | undefined;
}) {
  const layout = useMemo(
    () => (text ? shapeTextLayout(element, text, measureText) : null),
    [element, text],
  );
  if (!text || !layout) return null;
  return (
    <Text
      {...textProps(element, "center", theme)}
      text={text}
      x={layout.x}
      y={layout.y}
      width={layout.width}
      wrap="word"
      listening={false}
      perfectDrawEnabled={false}
    />
  );
}
