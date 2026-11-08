"use client";

import type { CanvasElement } from "@repo/common";
import { useMemo } from "react";
import { Rect, Text } from "react-konva";
import { textProps } from "../../lib/element-props";
import { ARROW_LABEL_PADDING as LABEL_PADDING, arrowLabelLayout } from "../../lib/text-edit";
import { measureText } from "../../lib/text-measure";
import { getCanvasTheme } from "@/shared/theme";
import type { ResolvedTheme } from "@/shared/ui/lib/theme-cookie";

/**
 * Arrow label centered on the arrow's midpoint, over a box in the canvas background of the
 * render theme that hides the line (export renders "light", so the box stays white there).
 */
export function ArrowLabel({
  element,
  theme,
  text,
}: {
  element: Extract<CanvasElement, { type: "arrow" }>;
  theme: ResolvedTheme;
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
        fill={getCanvasTheme(theme).arrowLabelBackground}
        listening={false}
        perfectDrawEnabled={false}
      />
      <Text
        {...textProps(element, "center", theme)}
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
