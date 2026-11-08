"use client";

import type { CanvasElement } from "@repo/common";
import { memo } from "react";
import { Group } from "react-konva";
import type { ResolvedTheme } from "@/shared/ui/lib/theme-cookie";
import { elementNodePropsEqual, groupProps } from "../../lib/element-props";
import { ImageShape } from "./ImageShape";
import type { MoveOffset } from "../../lib/element-props";
import {
  ArrowShape,
  DiamondShape,
  EllipseShape,
  FreedrawShape,
  LineShape,
  RectangleShape,
  TextShape,
} from "./shapes";

function renderShape(element: CanvasElement, hideText: boolean, theme: ResolvedTheme) {
  switch (element.type) {
    case "rectangle":
      return <RectangleShape element={element} hideText={hideText} theme={theme} />;
    case "ellipse":
      return <EllipseShape element={element} hideText={hideText} theme={theme} />;
    case "diamond":
      return <DiamondShape element={element} hideText={hideText} theme={theme} />;
    case "line":
      return <LineShape element={element} theme={theme} />;
    case "arrow":
      return <ArrowShape element={element} hideText={hideText} theme={theme} />;
    case "text":
      return <TextShape element={element} theme={theme} />;
    case "freedraw":
      return <FreedrawShape element={element} theme={theme} />;
    case "image":
      return <ImageShape element={element} theme={theme} />;
  }
}

/**
 * One element: a Group at the box center, offset by half the size and rotated around the
 * center (LLD 8.4). Not memoized: used directly for the draft, which changes without a new
 * version. hideText: drawn without its text while the text is edited in the textarea.
 * faded: marked by the eraser (preview). theme: the render theme (required, so every
 * caller chooses: the canvas passes the user's, export always "light").
 */
export function ElementShape({
  element,
  theme,
  offset,
  hideText = false,
  faded = false,
}: {
  element: CanvasElement;
  theme: ResolvedTheme;
  offset?: MoveOffset;
  hideText?: boolean;
  faded?: boolean;
}) {
  return (
    <Group
      id={element.id}
      name={`element element-${element.type}`}
      {...groupProps(element, offset, faded)}
    >
      {renderShape(element, hideText, theme)}
    </Group>
  );
}

/**
 * Committed elements: re-renders only when id, version, versionNonce, the move offset,
 * hideText, faded or the render theme change.
 */
export const ElementNode = memo(ElementShape, elementNodePropsEqual);
