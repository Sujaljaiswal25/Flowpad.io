import { describe, expect, it } from "vitest";
import { getAnchorPoint, nearestOutlinePoint, recomputeBoundArrows } from "../geometry/binding.js";
import { boxesIntersect, getElementBounds, getSelectionBounds } from "../geometry/bounds.js";
import {
  estimateTextSize,
  LABEL_WRAP_WIDTH,
  MIN_NODE_HEIGHT,
  MIN_NODE_WIDTH,
  specToElements,
} from "./diagram-layout.js";
import type { DiagramSpec } from "./diagram-spec.js";
import { canvasElementSchema, type CanvasElement } from "../elements/element.js";
import { DEFAULT_FONT_STACK } from "../elements/fonts.js";
import { getContainerTextBox } from "../geometry/geometry.js";
import { linearPointsInScene } from "../editing/linear-edit.js";
import type { MeasureText } from "../elements/text-layout.js";

type Arrow = Extract<CanvasElement, { type: "arrow" }>;
type Shape = Extract<CanvasElement, { type: "rectangle" | "diamond" | "ellipse" }>;

const shapesOf = (elements: CanvasElement[]) =>
  elements.filter((e): e is Shape => e.type !== "arrow");
const arrowsOf = (elements: CanvasElement[]) =>
  elements.filter((e): e is Arrow => e.type === "arrow");
const center = (e: CanvasElement) => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 });

/** A CI/CD flow with a decision, labelled edges and a cycle (fix -> build). */
const ciCd: DiagramSpec = {
  direction: "TB",
  nodes: [
    { id: "commit", label: "Commit", shape: "ellipse" },
    { id: "build", label: "Build", shape: "rectangle" },
    { id: "test", label: "Run tests", shape: "rectangle" },
    { id: "pass", label: "Tests pass?", shape: "diamond" },
    { id: "deploy", label: "Deploy to production", shape: "rectangle" },
    { id: "fix", label: "Fix the build", shape: "rectangle" },
    { id: "done", label: "Done", shape: "ellipse" },
  ],
  edges: [
    { from: "commit", to: "build" },
    { from: "build", to: "test" },
    { from: "test", to: "pass" },
    { from: "pass", to: "deploy", label: "yes" },
    { from: "pass", to: "fix", label: "no" },
    { from: "fix", to: "build" },
    { from: "deploy", to: "done" },
  ],
};

function chain(direction: DiagramSpec["direction"], count: number): DiagramSpec {
  const nodes = Array.from({ length: count }, (_, i) => ({
    id: `s${i}`,
    label: `Stage ${i}`,
    shape: "rectangle" as const,
  }));
  const edges = nodes.slice(1).map((node, i) => ({ from: `s${i}`, to: node.id }));
  return { direction, nodes, edges };
}

/** 40 nodes, 80 distinct edges, cycles included, labels up to 60 characters. */
function largest(): DiagramSpec {
  const nodes = Array.from({ length: 40 }, (_, i) => ({
    id: `n${i}`,
    label: i % 5 === 0 ? `${"Long label ".repeat(6)}`.slice(0, 60) : `Node ${i}`,
    shape: (["rectangle", "diamond", "ellipse"] as const)[i % 3]!,
  }));
  const edges = nodes.flatMap((_, i) => [
    { from: `n${i}`, to: `n${(i + 1) % 40}` },
    { from: `n${i}`, to: `n${(i + 3) % 40}`, label: i % 4 === 0 ? "maybe" : undefined },
  ]);
  return { direction: "TB", nodes, edges };
}

const disconnected: DiagramSpec = {
  direction: "LR",
  nodes: [
    { id: "a", label: "A", shape: "rectangle" },
    { id: "b", label: "B", shape: "rectangle" },
    { id: "c", label: "C", shape: "ellipse" },
    { id: "d", label: "D", shape: "diamond" },
    { id: "lonely", label: "On its own", shape: "rectangle" },
  ],
  edges: [
    { from: "a", to: "b" },
    { from: "c", to: "d" },
  ],
};

const ALL_SPECS: [string, DiagramSpec][] = [
  ["the TB flow", ciCd],
  ["an LR chain", chain("LR", 6)],
  ["a disconnected graph", disconnected],
  ["40 nodes and 80 edges", largest()],
];

describe("estimateTextSize", () => {
  it("is chars x fontSize x 0.6 wide and one line high", () => {
    expect(
      estimateTextSize({ text: "abcde", fontSize: 20, fontFamily: DEFAULT_FONT_STACK }),
    ).toEqual({ width: 60, height: 25 });
  });

  it("wraps at maxWidth", () => {
    // 30 chars x 12 px = 360 px: two lines of at most 240 px.
    const size = estimateTextSize({
      text: "x".repeat(30),
      fontSize: 20,
      fontFamily: DEFAULT_FONT_STACK,
      maxWidth: 240,
    });
    expect(size).toEqual({ width: 240, height: 50 });
  });
});

describe("specToElements", () => {
  it("makes one shape per node (in order) with its label as centered text", () => {
    const shapes = shapesOf(specToElements(ciCd));
    expect(shapes.map((s) => [s.type, s.text])).toEqual(ciCd.nodes.map((n) => [n.shape, n.label]));
    for (const shape of shapes) {
      expect(shape.textAlign).toBe("center");
      expect(shape.fontSize).toBeGreaterThan(0);
      expect(shape.fontFamily).toBe(DEFAULT_FONT_STACK);
    }
  });

  it("makes valid elements at version 1 with new unique ids", () => {
    const elements = specToElements(ciCd);
    for (const element of elements) {
      expect(canvasElementSchema.parse(element)).toEqual(element);
      expect(element.version).toBe(1);
      expect(Number.isInteger(element.versionNonce)).toBe(true);
      expect(element.isDeleted).toBe(false);
    }
    const ids = elements.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const node of ciCd.nodes) expect(ids).not.toContain(node.id);
    // A second run gets other ids.
    expect(specToElements(ciCd)[0]!.id).not.toBe(ids[0]);
  });

  it("gives increasing zIndex from zIndexStart, shapes below arrows", () => {
    const elements = specToElements(ciCd, { zIndexStart: 10 });
    expect(elements.map((e) => e.zIndex)).toEqual(elements.map((_, i) => 10 + i));
    const firstArrow = elements.findIndex((e) => e.type === "arrow");
    expect(elements.slice(firstArrow).every((e) => e.type === "arrow")).toBe(true);
    expect(specToElements(ciCd)[0]!.zIndex).toBe(1);
  });

  it.each(ALL_SPECS)("never overlaps shapes in %s", (_name, spec) => {
    const boxes = shapesOf(specToElements(spec)).map(getElementBounds);
    expect(boxes).toHaveLength(spec.nodes.length);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        expect(boxesIntersect(boxes[i]!, boxes[j]!), `shapes ${i} and ${j}`).toBe(false);
      }
    }
  });

  it.each(ALL_SPECS)("binds every arrow in %s to the shapes of its edge", (_name, spec) => {
    const elements = specToElements(spec);
    const shapes = shapesOf(elements);
    const arrows = arrowsOf(elements);
    expect(arrows).toHaveLength(spec.edges.length);
    const shapeOf = (nodeId: string) => shapes[spec.nodes.findIndex((n) => n.id === nodeId)]!;
    arrows.forEach((arrow, i) => {
      const edge = spec.edges[i]!;
      expect(arrow.startBinding?.elementId).toBe(shapeOf(edge.from).id);
      expect(arrow.endBinding?.elementId).toBe(shapeOf(edge.to).id);
    });
  });

  it.each(ALL_SPECS)("puts arrow ends exactly on their anchors in %s", (_name, spec) => {
    const elements = specToElements(spec);
    const byId = new Map(elements.map((e) => [e.id, e]));
    for (const arrow of arrowsOf(elements)) {
      const points = linearPointsInScene(arrow);
      expect(points.length).toBeGreaterThanOrEqual(2);
      const start = getAnchorPoint(
        byId.get(arrow.startBinding!.elementId)!,
        arrow.startBinding!.anchor,
      );
      const end = getAnchorPoint(byId.get(arrow.endBinding!.elementId)!, arrow.endBinding!.anchor);
      expect(points[0]!.x).toBeCloseTo(start.x, 9);
      expect(points[0]!.y).toBeCloseTo(start.y, 9);
      expect(points.at(-1)!.x).toBeCloseTo(end.x, 9);
      expect(points.at(-1)!.y).toBeCloseTo(end.y, 9);
    }
  });

  it.each(ALL_SPECS)("is left unchanged by recomputeBoundArrows in %s", (_name, spec) => {
    const elements = specToElements(spec);
    const before = JSON.parse(JSON.stringify(elements)) as CanvasElement[];
    const byId = new Map(elements.map((e) => [e.id, e]));
    expect(recomputeBoundArrows(byId, byId.keys())).toEqual([]);
    expect(elements).toEqual(before);
  });

  it("ends arrows on the outline of diamonds and ellipses, not on their boxes", () => {
    const elements = specToElements(ciCd);
    const byId = new Map(elements.map((e) => [e.id, e]));
    let checked = 0;
    for (const arrow of arrowsOf(elements)) {
      const points = linearPointsInScene(arrow);
      const ends = [
        [arrow.startBinding!, points[0]!],
        [arrow.endBinding!, points.at(-1)!],
      ] as const;
      for (const [binding, point] of ends) {
        const shape = byId.get(binding.elementId) as Shape;
        expect(nearestOutlinePoint(shape, point).distance).toBeLessThan(1e-6);
        if (shape.type !== "rectangle") checked++;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(4); // commit, pass (x3), done
  });

  it("flows top to bottom for TB and left to right for LR", () => {
    const tb = shapesOf(specToElements(chain("TB", 4))).map(center);
    const lr = shapesOf(specToElements(chain("LR", 4))).map(center);
    for (let i = 1; i < 4; i++) {
      expect(tb[i]!.y).toBeGreaterThan(tb[i - 1]!.y);
      expect(tb[i]!.x).toBeCloseTo(tb[0]!.x, 6);
      expect(lr[i]!.x).toBeGreaterThan(lr[i - 1]!.x);
      expect(lr[i]!.y).toBeCloseTo(lr[0]!.y, 6);
    }
  });

  it("draws a straight edge as a two-point arrow", () => {
    for (const arrow of arrowsOf(specToElements(chain("TB", 3)))) {
      expect(arrow.points).toHaveLength(2);
    }
  });

  it("sets the end arrowhead explicitly and no start arrowhead", () => {
    for (const arrow of arrowsOf(specToElements(ciCd))) {
      expect(arrow.endArrowhead).toBe("arrow");
      expect(arrow.startArrowhead).toBeNull();
    }
  });

  it("puts an edge label on its arrow as text", () => {
    const arrows = arrowsOf(specToElements(ciCd));
    expect(arrows.map((a) => a.text)).toEqual(ciCd.edges.map((e) => e.label));
    const yes = arrows[3]!;
    expect(yes.fontSize).toBeGreaterThan(0);
    expect(yes.fontFamily).toBe(DEFAULT_FONT_STACK);
  });

  it.each(ALL_SPECS)("starts %s at (0, 0)", (_name, spec) => {
    const bounds = getSelectionBounds(specToElements(spec))!;
    expect(bounds.minX).toBeCloseTo(0, 9);
    expect(bounds.minY).toBeCloseTo(0, 9);
  });

  it("skips self-loops", () => {
    const spec: DiagramSpec = {
      direction: "TB",
      nodes: [
        { id: "poll", label: "Poll", shape: "rectangle" },
        { id: "done", label: "Done", shape: "ellipse" },
      ],
      edges: [
        { from: "poll", to: "poll", label: "again" },
        { from: "poll", to: "done" },
      ],
    };
    const arrows = arrowsOf(specToElements(spec));
    expect(arrows).toHaveLength(1);
    expect(arrows[0]!.startBinding?.elementId).not.toBe(arrows[0]!.endBinding?.elementId);
  });

  it("keeps only the first of duplicate edges, but both directions of a pair", () => {
    const spec: DiagramSpec = {
      direction: "LR",
      nodes: [
        { id: "a", label: "Client", shape: "rectangle" },
        { id: "b", label: "Server", shape: "rectangle" },
      ],
      edges: [
        { from: "a", to: "b", label: "request" },
        { from: "a", to: "b", label: "again" },
        { from: "b", to: "a", label: "response" },
      ],
    };
    const elements = specToElements(spec);
    const [client, server] = shapesOf(elements);
    const arrows = arrowsOf(elements);
    expect(arrows.map((a) => a.text)).toEqual(["request", "response"]);
    expect(arrows[1]!.startBinding?.elementId).toBe(server!.id);
    expect(arrows[1]!.endBinding?.elementId).toBe(client!.id);
  });

  it("lays out a single node at (0, 0) with at least the minimum size", () => {
    const elements = specToElements({
      direction: "TB",
      nodes: [{ id: "only", label: "Hi", shape: "rectangle" }],
      edges: [],
    });
    expect(elements).toHaveLength(1);
    expect(elements[0]).toMatchObject({ x: 0, y: 0, width: MIN_NODE_WIDTH });
    expect(elements[0]!.height).toBeGreaterThanOrEqual(MIN_NODE_HEIGHT);
  });

  it("works with node ids that are object keys", () => {
    const spec: DiagramSpec = {
      direction: "TB",
      nodes: [
        { id: "__proto__", label: "A", shape: "rectangle" },
        { id: "constructor", label: "B", shape: "rectangle" },
        { id: "toString", label: "C", shape: "rectangle" },
      ],
      edges: [
        { from: "__proto__", to: "constructor" },
        { from: "constructor", to: "toString" },
      ],
    };
    const elements = specToElements(spec);
    expect(shapesOf(elements)).toHaveLength(3);
    expect(arrowsOf(elements)).toHaveLength(2);
  });

  it("sizes each shape so its label fits the shape's text box", () => {
    const label = "Deploy the release to every production region";
    const spec = (shape: Shape["type"]): DiagramSpec => ({
      direction: "TB",
      nodes: [{ id: "x", label, shape }],
      edges: [],
    });
    const text = estimateTextSize({
      text: label,
      fontSize: 20,
      fontFamily: DEFAULT_FONT_STACK,
      maxWidth: LABEL_WRAP_WIDTH,
    });
    const sizes = (["rectangle", "ellipse", "diamond"] as const).map((type) => {
      const shape = specToElements(spec(type))[0]!;
      const box = getContainerTextBox(shape);
      expect(box.width).toBeGreaterThanOrEqual(text.width);
      expect(box.height).toBeGreaterThanOrEqual(text.height);
      return shape.width;
    });
    // The diamond's text box is the smallest part of its box, so it is the widest shape.
    expect(sizes[2]).toBeGreaterThan(sizes[1]!);
    expect(sizes[1]).toBeGreaterThan(sizes[0]!);
  });

  it("measures with the injected function", () => {
    const calls: Parameters<MeasureText>[0][] = [];
    const measure: MeasureText = (input) => {
      calls.push(input);
      return { width: 500, height: 100 };
    };
    const elements = specToElements(chain("TB", 2), { measure });
    for (const shape of shapesOf(elements)) {
      expect(getContainerTextBox(shape).width).toBeGreaterThanOrEqual(500);
      expect(getContainerTextBox(shape).height).toBeGreaterThanOrEqual(100);
    }
    expect(calls[0]).toMatchObject({
      text: "Stage 0",
      fontFamily: DEFAULT_FONT_STACK,
      maxWidth: LABEL_WRAP_WIDTH,
    });
  });
});
