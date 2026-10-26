import { Graph, layout, type EdgeLabel, type GraphLabel, type NodeLabel } from "@dagrejs/dagre";
import { bindingFromPoint, getAnchorPoint } from "../geometry/binding.js";
import { getSelectionBounds } from "../geometry/bounds.js";
import type { DiagramSpec } from "./diagram-spec.js";
import { createElement } from "../elements/element-factory.js";
import type { CanvasElement } from "../elements/element.js";
import { DEFAULT_FONT_STACK, TEXT_LINE_HEIGHT } from "../elements/fonts.js";
import { CONTAINER_TEXT_PADDING, getElementCenter } from "../geometry/geometry.js";
import { withScenePoints } from "../editing/linear-edit.js";
import { DEFAULT_FONT_SIZE } from "../elements/style.js";
import { ARROW_LABEL_PADDING, type MeasureText, type TextSize } from "../elements/text-layout.js";
import type { Point } from "../geometry/viewport.js";

// Text-to-diagram layout, LLD 5.5 steps 5 and 6: a validated DiagramSpec becomes canvas
// elements. dagre places the nodes; each node becomes a shape with its label as text and
// each edge an arrow bound to both shapes, built with the same math as recomputeBoundArrows
// so recomputing changes nothing. Pure: text measurement is passed in (CLAUDE.md rule 7).
// Exported as "@repo/common/diagram-layout", not from the index, so the web app does not
// bundle dagre.

export const MIN_NODE_WIDTH = 120;
export const MIN_NODE_HEIGHT = 60;
/** Node labels wrap at this width. */
export const LABEL_WRAP_WIDTH = 240;
/** Space between a label and the edge of the shape's text box, on each side. */
const LABEL_PADDING = 12;
const NODE_SEP = 50;
const RANK_SEP = 70;
/** LLD 5.5: a character is about 0.6 of the font size wide. */
const CHAR_WIDTH = 0.6;
/** A point closer than this to the line through its neighbours is dropped. */
const COLLINEAR_PX = 0.5;

/** The default MeasureText: chars x fontSize x 0.6, wrapped at maxWidth. */
export const estimateTextSize: MeasureText = ({ text, fontSize, maxWidth }) => {
  let width = 0;
  let lines = 0;
  for (const line of text.split("\n")) {
    const lineWidth = line.length * fontSize * CHAR_WIDTH;
    if (maxWidth !== undefined && lineWidth > maxWidth) {
      lines += Math.ceil(lineWidth / maxWidth);
      width = Math.max(width, maxWidth);
    } else {
      lines += 1;
      width = Math.max(width, lineWidth);
    }
  }
  return { width, height: lines * fontSize * TEXT_LINE_HEIGHT };
};

export type SpecToElementsOptions = {
  /** Text measurement. Defaults to estimateTextSize. */
  measure?: MeasureText;
  /** zIndex of the first element; the others count up from it. */
  zIndexStart?: number;
};

type ShapeType = DiagramSpec["nodes"][number]["shape"];

/** How much of a shape's box its text box uses (getContainerTextBox). */
const TEXT_BOX_SHARE: Record<ShapeType, number> = {
  rectangle: 1,
  ellipse: Math.SQRT1_2,
  diamond: 0.5,
};

/** A box whose text box holds the label plus LABEL_PADDING, at least the minimum size. */
function shapeSize(type: ShapeType, text: TextSize): { width: number; height: number } {
  const extra = type === "rectangle" ? 2 * CONTAINER_TEXT_PADDING : 0;
  const side = (length: number) => (length + 2 * LABEL_PADDING) / TEXT_BOX_SHARE[type] + extra;
  return {
    width: Math.max(MIN_NODE_WIDTH, side(text.width)),
    height: Math.max(MIN_NODE_HEIGHT, side(text.height)),
  };
}

type IndexedEdge = { from: number; to: number; label: string | undefined };

/**
 * The edges as node indexes. Self-loops are skipped (an arrow from a shape back to itself
 * has no clean route) and of duplicate edges only the first is kept; a -> b and b -> a are
 * different edges.
 */
function uniqueEdges(spec: DiagramSpec): IndexedEdge[] {
  const indexOf = new Map(spec.nodes.map((node, i) => [node.id, i]));
  const seen = new Set<string>();
  const result: IndexedEdge[] = [];
  for (const edge of spec.edges) {
    const from = indexOf.get(edge.from);
    const to = indexOf.get(edge.to);
    if (from === undefined || to === undefined || from === to) continue;
    const key = `${from}>${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ from, to, label: edge.label || undefined });
  }
  return result;
}

/** Drops points on the straight line between their neighbours (dagre adds one per rank). */
function withoutCollinear(points: readonly Point[]): Point[] {
  return points.filter((p, i) => {
    const a = points[i - 1];
    const b = points[i + 1];
    if (!a || !b) return true;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const cross = (p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x);
    return length > 0 && Math.abs(cross) / length > COLLINEAR_PX;
  });
}

/**
 * The elements for `spec`: one shape per node (in node order), then one arrow per kept edge
 * (in edge order). All new ids at version 1, zIndex counting up from `zIndexStart`, and the
 * bounding box (getSelectionBounds) starting at (0, 0) so the client can place it.
 */
export function specToElements(
  spec: DiagramSpec,
  { measure = estimateTextSize, zIndexStart = 1 }: SpecToElementsOptions = {},
): CanvasElement[] {
  const textStyle = { fontSize: DEFAULT_FONT_SIZE, fontFamily: DEFAULT_FONT_STACK };
  const graph = new Graph<GraphLabel, NodeLabel, EdgeLabel>();
  graph.setGraph({ rankdir: spec.direction, nodesep: NODE_SEP, ranksep: RANK_SEP });
  graph.setDefaultEdgeLabel(() => ({}));

  // dagre keys are node indexes: the spec's ids come from Gemini and may be "__proto__".
  spec.nodes.forEach((node, i) => {
    const text = measure({ text: node.label, ...textStyle, maxWidth: LABEL_WRAP_WIDTH });
    graph.setNode(String(i), shapeSize(node.shape, text));
  });
  const edges = uniqueEdges(spec);
  for (const { from, to, label } of edges) {
    // A labelled edge gets room for its label between the ranks.
    const size = label ? measure({ text: label, ...textStyle }) : null;
    graph.setEdge(
      String(from),
      String(to),
      size
        ? {
            width: size.width + 2 * ARROW_LABEL_PADDING,
            height: size.height + 2 * ARROW_LABEL_PADDING,
            labelpos: "c",
          }
        : {},
    );
  }
  layout(graph);

  let zIndex = zIndexStart;
  const shapes = spec.nodes.map((node, i) => {
    const { x = 0, y = 0, width, height } = graph.node(String(i));
    return createElement({
      type: node.shape,
      x: x - width / 2,
      y: y - height / 2,
      width,
      height,
      text: node.label,
      ...textStyle,
      textAlign: "center",
      zIndex: zIndex++,
    });
  });

  const arrows = edges.map(({ from, to, label }) => {
    const start = shapes[from]!;
    const end = shapes[to]!;
    // dagre ends the route on each node's box; the bindings move the ends to the outline.
    const route = graph.edge(String(from), String(to)).points ?? [];
    const startBinding = bindingFromPoint(start, route[0] ?? getElementCenter(end));
    const endBinding = bindingFromPoint(end, route.at(-1) ?? getElementCenter(start));
    const points = withoutCollinear([
      getAnchorPoint(start, startBinding.anchor),
      ...route.slice(1, -1),
      getAnchorPoint(end, endBinding.anchor),
    ]);
    const arrow = createElement({
      type: "arrow",
      startBinding,
      endBinding,
      // Missing arrowheads mean none (LLD 8.4).
      startArrowhead: null,
      endArrowhead: "arrow",
      ...(label ? { text: label, ...textStyle } : {}),
      zIndex: zIndex++,
    });
    return withScenePoints(arrow, points);
  });

  const elements: CanvasElement[] = [...shapes, ...arrows];
  const bounds = getSelectionBounds(elements);
  if (!bounds) return elements;
  return elements.map((element) => ({
    ...element,
    x: element.x - bounds.minX,
    y: element.y - bounds.minY,
  }));
}
