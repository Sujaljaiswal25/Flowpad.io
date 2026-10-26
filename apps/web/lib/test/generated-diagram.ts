import type { CanvasElement, DiagramSpec } from "@repo/common";
import { specToElements } from "@repo/common/diagram-layout";

// Test fixture: a diagram as POST /ai/generate returns it (LLD 5.5 step 6).

/** `nodes` rectangles in a chain plus a skip edge every other node; starts at (0, 0). */
export function generatedDiagram(nodes = 40): CanvasElement[] {
  const spec: DiagramSpec = {
    direction: "TB",
    nodes: Array.from({ length: nodes }, (_, i) => ({
      id: `n${i}`,
      label: `Node ${i}`,
      shape: (["rectangle", "diamond", "ellipse"] as const)[i % 3]!,
    })),
    edges: Array.from({ length: nodes }, (_, i) => i).flatMap((i) => [
      ...(i + 1 < nodes ? [{ from: `n${i}`, to: `n${i + 1}` }] : []),
      ...(i % 2 === 0 && i + 2 < nodes ? [{ from: `n${i}`, to: `n${i + 2}` }] : []),
    ]),
  };
  return specToElements(spec);
}
