"use client";

import { getArrowheadPoints, getDiamondPoints } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { Ellipse, Line, Rect, Text } from "react-konva";
import { strokeProps, textProps } from "../../../lib/canvas/element-props";
import { ArrowLabel } from "./ArrowLabel";
import { ShapeText } from "./ShapeText";

// One renderer per element type (LLD 8.4). Each draws in local box coordinates inside the
// element's Group (see ElementNode).

type ElementOf<T extends CanvasElement["type"]> = Extract<CanvasElement, { type: T }>;

/** While its text is edited, a shape or arrow is drawn without it (the textarea shows it). */
interface ShapeProps<T extends CanvasElement["type"]> {
  element: ElementOf<T>;
  hideText?: boolean;
}

/** Lines and arrows are easy to click. */
const LINE_HIT_STROKE_WIDTH = 12;

export function RectangleShape({ element, hideText }: ShapeProps<"rectangle">) {
  return (
    <>
      <Rect
        {...strokeProps(element)}
        width={element.width}
        height={element.height}
        cornerRadius={element.roundness ?? 0}
        perfectDrawEnabled={false}
      />
      <ShapeText element={element} text={hideText ? undefined : element.text} />
    </>
  );
}

export function EllipseShape({ element, hideText }: ShapeProps<"ellipse">) {
  return (
    <>
      <Ellipse
        {...strokeProps(element)}
        x={element.width / 2}
        y={element.height / 2}
        radiusX={element.width / 2}
        radiusY={element.height / 2}
        perfectDrawEnabled={false}
      />
      <ShapeText element={element} text={hideText ? undefined : element.text} />
    </>
  );
}

export function DiamondShape({ element, hideText }: ShapeProps<"diamond">) {
  const points = getDiamondPoints(element).flatMap((p) => [p.x, p.y]);
  return (
    <>
      <Line
        {...strokeProps(element)}
        points={points}
        closed
        lineJoin="round"
        perfectDrawEnabled={false}
      />
      <ShapeText element={element} text={hideText ? undefined : element.text} />
    </>
  );
}

function linePoints(element: ElementOf<"line" | "arrow">): number[] {
  return (element.points ?? []).flatMap(([x, y]) => [x, y]);
}

export function LineShape({ element }: { element: ElementOf<"line"> }) {
  return (
    <Line
      {...strokeProps(element)}
      fill={undefined}
      points={linePoints(element)}
      lineCap="round"
      lineJoin="round"
      hitStrokeWidth={LINE_HIT_STROKE_WIDTH}
      perfectDrawEnabled={false}
    />
  );
}

export function ArrowShape({ element, hideText }: ShapeProps<"arrow">) {
  const points = element.points ?? [];
  const heads = [
    element.startArrowhead
      ? getArrowheadPoints(points, "start", element.startArrowhead, element.strokeWidth)
      : null,
    element.endArrowhead
      ? getArrowheadPoints(points, "end", element.endArrowhead, element.strokeWidth)
      : null,
  ];
  return (
    <>
      <Line
        {...strokeProps(element)}
        fill={undefined}
        points={linePoints(element)}
        lineCap="round"
        lineJoin="round"
        hitStrokeWidth={LINE_HIT_STROKE_WIDTH}
        perfectDrawEnabled={false}
      />
      {heads.map((head, i) =>
        head ? (
          <Line
            key={i === 0 ? "start" : "end"}
            name={i === 0 ? "arrowhead-start" : "arrowhead-end"}
            points={head.points.flatMap((p) => [p.x, p.y])}
            closed={head.closed}
            stroke={element.strokeColor}
            strokeWidth={element.strokeWidth}
            fill={head.closed ? element.strokeColor : undefined}
            lineCap="round"
            lineJoin="round"
            hitStrokeWidth={LINE_HIT_STROKE_WIDTH}
            perfectDrawEnabled={false}
          />
        ) : null,
      )}
      <ArrowLabel element={element} text={hideText ? undefined : element.text} />
    </>
  );
}

/** Smoothing for freedraw strokes (LLD 8.4). */
const FREEDRAW_TENSION = 0.4;

export function FreedrawShape({ element }: { element: ElementOf<"freedraw"> }) {
  return (
    <Line
      {...strokeProps(element)}
      fill={undefined}
      points={(element.points ?? []).flatMap(([x, y]) => [x, y])}
      tension={FREEDRAW_TENSION}
      lineCap="round"
      lineJoin="round"
      hitStrokeWidth={LINE_HIT_STROKE_WIDTH}
      perfectDrawEnabled={false}
    />
  );
}

export function TextShape({ element }: { element: ElementOf<"text"> }) {
  return (
    <Text
      {...textProps(element, "left")}
      text={element.text ?? ""}
      width={element.width > 0 ? element.width : undefined}
      wrap="none"
      perfectDrawEnabled={false}
    />
  );
}
