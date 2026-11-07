import { z } from "zod";
import { imageSrcHeadValid } from "./image.js";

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

/**
 * Size limits for one element (LLD 3.1), so a single message or stored scene cannot grow
 * without bound. Coordinates, sizes, zIndex and font sizes stay within +-maxCoordinate.
 */
export const ELEMENT_LIMITS = {
  maxCoordinate: 10_000_000,
  maxIdLength: 64,
  maxColorLength: 64,
  maxFontFamilyLength: 200,
  maxGroupIds: 50,
  /** Freedraw keeps at most 5,000 raw points (LLD 8.5). */
  maxPoints: 5000,
  /** Image data URIs; a WS message is 512 KB at most anyway. */
  maxImageSrcLength: 500_000,
} as const;

/** A finite number within +-maxCoordinate (zod rejects NaN and Infinity). */
const coordinate = () =>
  z.number().min(-ELEMENT_LIMITS.maxCoordinate).max(ELEMENT_LIMITS.maxCoordinate);

const idSchema = z.string().min(1).max(ELEMENT_LIMITS.maxIdLength);
const colorSchema = z.string().max(ELEMENT_LIMITS.maxColorLength);

const pointSchema = z.tuple([coordinate(), coordinate()]);

export const bindingSchema = z.object({
  elementId: idSchema,
  // Position inside the bound element's box, 0..1 on each axis.
  anchor: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
});
export type Binding = z.infer<typeof bindingSchema>;

const baseFields = {
  id: idSchema,
  // x, y is the top-left of the unrotated box.
  x: coordinate(),
  y: coordinate(),
  width: coordinate(),
  height: coordinate(),
  angle: coordinate(), // radians, around the box center
  strokeColor: colorSchema,
  fillColor: colorSchema,
  strokeWidth: coordinate(),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]),
  opacity: z.number().min(0).max(100),
  roundness: coordinate().nullable(), // corner radius for rectangle
  groupIds: z.array(idSchema).max(ELEMENT_LIMITS.maxGroupIds),
  zIndex: coordinate(), // fractional allowed
  locked: z.boolean(),
  // sync metadata
  version: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  versionNonce: z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
  isDeleted: z.boolean(),
  updatedAt: z.number().min(0).max(Number.MAX_SAFE_INTEGER), // epoch ms, set by the client
};

/** Longest text an element may hold (the editing textarea uses the same cap). */
export const MAX_TEXT_LENGTH = 5000;

// Text elements, text inside shapes, arrow labels.
const textFields = {
  text: z.string().max(MAX_TEXT_LENGTH).optional(),
  fontSize: coordinate().optional(),
  fontFamily: z.string().max(ELEMENT_LIMITS.maxFontFamilyLength).optional(),
  textAlign: z.enum(["left", "center", "right"]).optional(),
};

const arrowheadSchema = z.enum(["arrow", "triangle"]).nullable().optional();

// Line, arrow, freedraw: points are relative to x, y.
const pointsField = { points: z.array(pointSchema).max(ELEMENT_LIMITS.maxPoints).optional() };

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
  z.object({
    type: z.literal("image"),
    ...baseFields,
    // A PNG, JPEG, WebP or GIF base64 data URI. Cheap check only (prefix, length, the
    // signature in the first base64 characters); insert, import and render run checkImageDataUri.
    src: z
      .string()
      .max(ELEMENT_LIMITS.maxImageSrcLength)
      .refine(imageSrcHeadValid, "Not a PNG, JPEG, WebP or GIF data URI.")
      .optional(),
  }),
]);
export type CanvasElement = z.infer<typeof canvasElementSchema>;
