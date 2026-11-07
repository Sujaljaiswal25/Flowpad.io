import { z } from "zod";

// What Gemini must return for text-to-diagram, LLD section 3.3.

export const DIAGRAM_MAX_NODES = 40;
export const DIAGRAM_MAX_EDGES = 80;
export const DIAGRAM_LABEL_MAX = 60;

const labelSchema = z.string().max(DIAGRAM_LABEL_MAX);

export const diagramNodeSchema = z.object({
  id: z.string(),
  label: labelSchema,
  shape: z.enum(["rectangle", "diamond", "ellipse"]),
});

export const diagramEdgeSchema = z.object({
  from: z.string(),
  to: z.string(),
  label: labelSchema.optional(),
});

export const diagramSpecSchema = z
  .object({
    // TB when missing (LLD 5.5).
    direction: z.enum(["TB", "LR"]).default("TB"),
    nodes: z.array(diagramNodeSchema).min(1).max(DIAGRAM_MAX_NODES),
    edges: z.array(diagramEdgeSchema).max(DIAGRAM_MAX_EDGES),
  })
  .superRefine((spec, ctx) => {
    // Clear messages here go back to Gemini on the retry (LLD 5.5).
    const ids = new Set<string>();
    spec.nodes.forEach((node, i) => {
      if (ids.has(node.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["nodes", i, "id"],
          message: `Duplicate node id "${node.id}"`,
        });
      }
      ids.add(node.id);
    });
    spec.edges.forEach((edge, i) => {
      for (const end of ["from", "to"] as const) {
        if (!ids.has(edge[end])) {
          ctx.addIssue({
            code: "custom",
            path: ["edges", i, end],
            message: `Edge ${end} "${edge[end]}" does not match any node id`,
          });
        }
      }
    });
  });

export type DiagramNode = z.infer<typeof diagramNodeSchema>;
export type DiagramEdge = z.infer<typeof diagramEdgeSchema>;
export type DiagramSpec = z.infer<typeof diagramSpecSchema>;
