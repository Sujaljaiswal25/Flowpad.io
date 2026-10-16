import { z } from "zod";

// Canvas element schema, LLD section 3.1. Field optionality matches the LLD exactly;
// the discriminated union only decides which optional fields each type may carry.
// Unknown fields are stripped, not rejected.

export const elementTypeSchema = z.enum([
  "rectangle",
  "diamond",
  "ellipse",
  "line",
  "arrow",
  "freedraw",
  "text",
  "image",
]);
export type ElementType = z.infer<typeof elementTypeSchema>;

const pointSchema = z.tuple([z.number(), z.number()]);

export const bindingSchema = z.object({
  elementId: z.string(),
  // Position inside the bound element's box, 0..1 on each axis.
  anchor: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
});
export type Binding = z.infer<typeof bindingSchema>;

const baseFields = {
  id: z.string(),
  // x, y is the top-left of the unrotated box.
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  angle: z.number(), // radians, around the box center
  strokeColor: z.string(),
  fillColor: z.string(),
  strokeWidth: z.number(),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]),
  opacity: z.number().min(0).max(100),
  roundness: z.number().nullable(), // corner radius for rectangle
  groupIds: z.array(z.string()),
  zIndex: z.number(), // fractional allowed
  locked: z.boolean(),
  // sync metadata
  version: z.number().int(),
  versionNonce: z.number().int(),
  isDeleted: z.boolean(),
  updatedAt: z.number(),
};

/** Longest text an element may hold (the editing textarea uses the same cap). */
export const MAX_TEXT_LENGTH = 5000;

// Text elements, text inside shapes, arrow labels.
const textFields = {
  text: z.string().max(MAX_TEXT_LENGTH).optional(),
  fontSize: z.number().optional(),
  fontFamily: z.string().optional(),
  textAlign: z.enum(["left", "center", "right"]).optional(),
};

const arrowheadSchema = z.enum(["arrow", "triangle"]).nullable().optional();

// Line, arrow, freedraw: points are relative to x, y.
const pointsField = { points: z.array(pointSchema).optional() };

const linearFields = {
  ...pointsField,
  startBinding: bindingSchema.nullable().optional(),
  endBinding: bindingSchema.nullable().optional(),
  startArrowhead: arrowheadSchema,
  endArrowhead: arrowheadSchema,
};

export const canvasElementSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("rectangle"), ...baseFields, ...textFields }),
  z.object({ type: z.literal("diamond"), ...baseFields, ...textFields }),
  z.object({ type: z.literal("ellipse"), ...baseFields, ...textFields }),
  z.object({ type: z.literal("text"), ...baseFields, ...textFields }),
  z.object({ type: z.literal("line"), ...baseFields, ...linearFields }),
  z.object({ type: z.literal("arrow"), ...baseFields, ...linearFields, ...textFields }),
  z.object({ type: z.literal("freedraw"), ...baseFields, ...pointsField }),
  z.object({ type: z.literal("image"), ...baseFields, src: z.string().optional() }), // data URI
]);
export type CanvasElement = z.infer<typeof canvasElementSchema>;
