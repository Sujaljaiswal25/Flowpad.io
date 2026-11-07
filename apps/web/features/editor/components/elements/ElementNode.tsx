"use client";

import type { CanvasElement } from "@repo/common";
import { memo } from "react";
import { Group } from "react-konva";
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

function renderShape(element: CanvasElement, hideText: boolean) {
  switch (element.type) {
    case "rectangle":
      return <RectangleShape element={element} hideText={hideText} />;
    case "ellipse":
      return <EllipseShape element={element} hideText={hideText} />;
    case "diamond":
      return <DiamondShape element={element} hideText={hideText} />;
    case "line":
      return <LineShape element={element} />;
    case "arrow":
      return <ArrowShape element={element} hideText={hideText} />;
    case "text":
      return <TextShape element={element} />;
    case "freedraw":
      return <FreedrawShape element={element} />;
    case "image":
      return <ImageShape element={element} />;
  }
}

/**
 * One element: a Group at the box center, offset by half the size and rotated around the
 * center (LLD 8.4). Not memoized: used directly for the draft, which changes without a new
 * version. hideText: drawn without its text while the text is edited in the textarea.
 * faded: marked by the eraser (preview).
 */
export function ElementShape({
  element,
  offset,
  hideText = false,
  faded = false,
}: {
  element: CanvasElement;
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
      {renderShape(element, hideText)}
    </Group>
  );
}

/**
 * Committed elements: re-renders only when id, version, versionNonce, the move offset,
 * hideText or faded change.
 */
export const ElementNode = memo(ElementShape, elementNodePropsEqual);
