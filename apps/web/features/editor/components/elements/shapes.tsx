"use client";

import { getArrowheadPoints, getDiamondPoints } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { Ellipse, Line, Rect, Text } from "react-konva";
import type { ResolvedTheme } from "@/shared/ui/lib/theme-cookie";
import { strokeProps, textProps } from "../../lib/element-props";
import { themeColor } from "../../lib/theme-color";
import { ArrowLabel } from "./ArrowLabel";
import { ShapeText } from "./ShapeText";

// One renderer per element type (LLD 8.4). Each draws in local box coordinates inside the
// element's Group (see ElementNode).

type ElementOf<T extends CanvasElement["type"]> = Extract<CanvasElement, { type: T }>;

/** While its text is edited, a shape or arrow is drawn without it (the textarea shows it). */
interface ShapeProps<T extends CanvasElement["type"]> {
  element: ElementOf<T>;
  theme: ResolvedTheme;
  hideText?: boolean;
}

/** Lines and arrows are easy to click. */
const LINE_HIT_STROKE_WIDTH = 12;

export function RectangleShape({ element, theme, hideText }: ShapeProps<"rectangle">) {
  return (
    <>
      <Rect
        {...strokeProps(element, theme)}
        width={element.width}
        height={element.height}
        cornerRadius={element.roundness ?? 0}
        perfectDrawEnabled={false}
      />
      <ShapeText element={element} theme={theme} text={hideText ? undefined : element.text} />
    </>
  );
}

export function EllipseShape({ element, theme, hideText }: ShapeProps<"ellipse">) {
  return (
    <>
      <Ellipse
        {...strokeProps(element, theme)}
        x={element.width / 2}
        y={element.height / 2}
        radiusX={element.width / 2}
        radiusY={element.height / 2}
        perfectDrawEnabled={false}
      />
      <ShapeText element={element} theme={theme} text={hideText ? undefined : element.text} />
    </>
  );
}

export function DiamondShape({ element, theme, hideText }: ShapeProps<"diamond">) {
  const points = getDiamondPoints(element).flatMap((p) => [p.x, p.y]);
  return (
    <>
      <Line
        {...strokeProps(element, theme)}
        points={points}
        closed
        lineJoin="round"
        perfectDrawEnabled={false}
      />
      <ShapeText element={element} theme={theme} text={hideText ? undefined : element.text} />
    </>
  );
}

function linePoints(element: ElementOf<"line" | "arrow">): number[] {
  return (element.points ?? []).flatMap(([x, y]) => [x, y]);
}

export function LineShape({ element, theme }: ShapeProps<"line">) {
  return (
    <Line
      {...strokeProps(element, theme)}
      fill={undefined}
      points={linePoints(element)}
      lineCap="round"
      lineJoin="round"
      hitStrokeWidth={LINE_HIT_STROKE_WIDTH}
      perfectDrawEnabled={false}
    />
  );
}

export function ArrowShape({ element, theme, hideText }: ShapeProps<"arrow">) {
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
        {...strokeProps(element, theme)}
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
            stroke={themeColor(element.strokeColor, theme)}
            strokeWidth={element.strokeWidth}
            fill={head.closed ? themeColor(element.strokeColor, theme) : undefined}
            lineCap="round"
            lineJoin="round"
            hitStrokeWidth={LINE_HIT_STROKE_WIDTH}
            perfectDrawEnabled={false}
          />
        ) : null,
      )}
      <ArrowLabel element={element} theme={theme} text={hideText ? undefined : element.text} />
    </>
  );
}

/** Smoothing for freedraw strokes (LLD 8.4). */
const FREEDRAW_TENSION = 0.4;

export function FreedrawShape({ element, theme }: ShapeProps<"freedraw">) {
  return (
    <Line
      {...strokeProps(element, theme)}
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

export function TextShape({ element, theme }: ShapeProps<"text">) {
  return (
    <Text
      {...textProps(element, "left", theme)}
      text={element.text ?? ""}
      width={element.width > 0 ? element.width : undefined}
      wrap="none"
      perfectDrawEnabled={false}
    />
  );
}
