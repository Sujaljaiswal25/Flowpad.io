import { describe, expect, it } from "vitest";
import {
  DIAGRAM_LABEL_MAX,
  DIAGRAM_MAX_EDGES,
  DIAGRAM_MAX_NODES,
  diagramSpecSchema,
} from "./diagram-spec.js";

const validSpec = {
  direction: "TB",
  nodes: [
    { id: "start", label: "Start", shape: "ellipse" },
    { id: "check", label: "Tests pass?", shape: "diamond" },
    { id: "deploy", label: "Deploy", shape: "rectangle" },
  ],
  edges: [
    { from: "start", to: "check" },
    { from: "check", to: "deploy", label: "yes" },
  ],
};

function nodes(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `n${i}`,
    label: `Node ${i}`,
    shape: "rectangle",
  }));
}

describe("diagramSpecSchema", () => {
  it("uses the limits from the LLD", () => {
    expect([DIAGRAM_MAX_NODES, DIAGRAM_MAX_EDGES, DIAGRAM_LABEL_MAX]).toEqual([40, 80, 60]);
  });

  it("accepts a valid spec", () => {
    expect(diagramSpecSchema.parse(validSpec)).toEqual(validSpec);
  });

  it("accepts exactly 40 nodes and 80 edges", () => {
    const edges = Array.from({ length: 80 }, (_, i) => ({ from: `n${i % 40}`, to: "n0" }));
    expect(diagramSpecSchema.safeParse({ ...validSpec, nodes: nodes(40), edges }).success).toBe(
      true,
    );
  });

  it("rejects a spec with no nodes", () => {
    expect(diagramSpecSchema.safeParse({ ...validSpec, nodes: [], edges: [] }).success).toBe(false);
  });

  it("rejects more than 40 nodes", () => {
    expect(diagramSpecSchema.safeParse({ ...validSpec, nodes: nodes(41), edges: [] }).success).toBe(
      false,
    );
  });

  it("rejects more than 80 edges", () => {
    const edges = Array.from({ length: 81 }, () => ({ from: "start", to: "check" }));
    expect(diagramSpecSchema.safeParse({ ...validSpec, edges }).success).toBe(false);
  });

  it("accepts a 60 character label and rejects a 61 character node label", () => {
    const withLabel = (label: string) => ({
      ...validSpec,
      nodes: [{ id: "start", label, shape: "rectangle" }],
      edges: [],
    });
    expect(diagramSpecSchema.safeParse(withLabel("x".repeat(60))).success).toBe(true);
    expect(diagramSpecSchema.safeParse(withLabel("x".repeat(61))).success).toBe(false);
  });

  it("rejects a 61 character edge label", () => {
    const edges = [{ from: "start", to: "check", label: "x".repeat(61) }];
    expect(diagramSpecSchema.safeParse({ ...validSpec, edges }).success).toBe(false);
  });

  it("rejects an unknown shape", () => {
    const spec = { ...validSpec, nodes: [{ id: "a", label: "A", shape: "hexagon" }], edges: [] };
    expect(diagramSpecSchema.safeParse(spec).success).toBe(false);
  });

  it("defaults a missing direction to TB", () => {
    const withoutDirection = { nodes: validSpec.nodes, edges: validSpec.edges };
    expect(diagramSpecSchema.parse(withoutDirection).direction).toBe("TB");
    expect(diagramSpecSchema.parse({ ...withoutDirection, direction: undefined }).direction).toBe(
      "TB",
    );
  });

  it("rejects an unknown direction", () => {
    expect(diagramSpecSchema.safeParse({ ...validSpec, direction: "RL" }).success).toBe(false);
    expect(diagramSpecSchema.safeParse({ ...validSpec, direction: null }).success).toBe(false);
  });

  it("rejects duplicate node ids", () => {
    const spec = {
      ...validSpec,
      nodes: [
        { id: "a", label: "A", shape: "rectangle" },
        { id: "a", label: "B", shape: "rectangle" },
      ],
      edges: [],
    };
    expect(diagramSpecSchema.safeParse(spec).success).toBe(false);
  });

  it("rejects an edge that points to a missing node", () => {
    const edges = [{ from: "start", to: "nowhere" }];
    const result = diagramSpecSchema.safeParse({ ...validSpec, edges });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain("nowhere");
  });
});
