import { describe, expect, it } from "vitest";
import {
  ELEMENT_LIMITS,
  MAX_TEXT_LENGTH,
  canvasElementSchema,
  elementTypeSchema,
} from "./element.js";

const base = {
  id: "el-1",
  x: 10,
  y: 20,
  width: 100,
  height: 50,
  angle: 0,
  strokeColor: "#1e1e1e",
  fillColor: "transparent",
  strokeWidth: 2,
  strokeStyle: "solid",
  opacity: 100,
  roundness: null,
  groupIds: [],
  zIndex: 1.5,
  locked: false,
  version: 1,
  versionNonce: 123456,
  isDeleted: false,
  updatedAt: 1760000000000,
};

/** A PNG signature plus the start of an IHDR chunk. */
const PNG_SRC = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";

const textFields = { text: "Hello", fontSize: 20, fontFamily: "Inter", textAlign: "center" };
const linearFields = {
  points: [
    [0, 0],
    [100, 50],
  ],
  startBinding: { elementId: "el-2", anchor: [0.5, 1] },
  endBinding: null,
  startArrowhead: null,
  endArrowhead: "arrow",
};

const validByType = {
  rectangle: { ...base, type: "rectangle", roundness: 8, ...textFields },
  diamond: { ...base, type: "diamond", ...textFields },
  ellipse: { ...base, type: "ellipse" },
  text: { ...base, type: "text", ...textFields },
  line: { ...base, type: "line", ...linearFields },
  arrow: { ...base, type: "arrow", ...linearFields, text: "label" },
  freedraw: { ...base, type: "freedraw", points: linearFields.points },
  image: { ...base, type: "image", src: PNG_SRC },
};

describe("canvasElementSchema", () => {
  it("has a valid sample for every element type", () => {
    expect(Object.keys(validByType).sort()).toEqual([...elementTypeSchema.options].sort());
  });

  it.each(Object.entries(validByType))("accepts a valid %s element", (_type, element) => {
    expect(canvasElementSchema.parse(element)).toEqual(element);
  });

  it("caps text at MAX_TEXT_LENGTH characters", () => {
    const at = { ...validByType.text, text: "x".repeat(MAX_TEXT_LENGTH) };
    const over = { ...validByType.text, text: "x".repeat(MAX_TEXT_LENGTH + 1) };
    expect(MAX_TEXT_LENGTH).toBe(5000);
    expect(canvasElementSchema.safeParse(at).success).toBe(true);
    expect(canvasElementSchema.safeParse(over).success).toBe(false);
    expect(
      canvasElementSchema.safeParse({ ...validByType.rectangle, text: over.text }).success,
    ).toBe(false);
  });

  it("accepts a tombstone", () => {
    const deleted = { ...validByType.rectangle, isDeleted: true };
    expect(canvasElementSchema.safeParse(deleted).success).toBe(true);
  });

  it("rejects an unknown type", () => {
    expect(canvasElementSchema.safeParse({ ...base, type: "star" }).success).toBe(false);
  });

  it("rejects opacity above 100", () => {
    const element = { ...validByType.ellipse, opacity: 101 };
    expect(canvasElementSchema.safeParse(element).success).toBe(false);
  });

  it("rejects a binding anchor outside 0..1", () => {
    const element = {
      ...validByType.arrow,
      startBinding: { elementId: "el-2", anchor: [1.5, 0] },
    };
    expect(canvasElementSchema.safeParse(element).success).toBe(false);
  });

  it("rejects a missing sync field", () => {
    const element: Record<string, unknown> = { ...validByType.rectangle };
    delete element.versionNonce;
    expect(canvasElementSchema.safeParse(element).success).toBe(false);
  });

  it("rejects a non-integer version", () => {
    const element = { ...validByType.rectangle, version: 1.5 };
    expect(canvasElementSchema.safeParse(element).success).toBe(false);
  });

  it("rejects non-finite numbers", () => {
    const element = { ...validByType.rectangle, x: Number.POSITIVE_INFINITY };
    expect(canvasElementSchema.safeParse(element).success).toBe(false);
  });

  it("strips fields that do not belong to the type", () => {
    const parsed = canvasElementSchema.parse({ ...validByType.ellipse, points: [[0, 0]] });
    expect(parsed).not.toHaveProperty("points");
  });
});

describe("canvasElementSchema limits", () => {
  const ok = (value: unknown) => canvasElementSchema.safeParse(value).success;
  const max = ELEMENT_LIMITS.maxCoordinate;

  it("bounds numbers to +-10 million and rejects non-finite ones", () => {
    for (const field of ["x", "y", "width", "height", "angle", "strokeWidth", "zIndex"]) {
      expect(ok({ ...validByType.rectangle, [field]: max }), field).toBe(true);
      expect(ok({ ...validByType.rectangle, [field]: -max }), field).toBe(true);
      expect(ok({ ...validByType.rectangle, [field]: max + 1 }), field).toBe(false);
      expect(ok({ ...validByType.rectangle, [field]: -max - 1 }), field).toBe(false);
      expect(ok({ ...validByType.rectangle, [field]: Infinity }), field).toBe(false);
      expect(ok({ ...validByType.rectangle, [field]: NaN }), field).toBe(false);
    }
    expect(ok({ ...validByType.rectangle, roundness: max + 1 })).toBe(false);
    expect(ok({ ...validByType.text, fontSize: max + 1 })).toBe(false);
    expect(ok({ ...validByType.line, points: [[0, max + 1]] })).toBe(false);
  });

  it("keeps sync metadata as safe integers (updatedAt is epoch ms, above the coordinate cap)", () => {
    expect(ok({ ...validByType.rectangle, updatedAt: Date.now() })).toBe(true);
    expect(ok({ ...validByType.rectangle, updatedAt: -1 })).toBe(false);
    expect(ok({ ...validByType.rectangle, updatedAt: Infinity })).toBe(false);
    expect(ok({ ...validByType.rectangle, version: 0 })).toBe(false);
    expect(ok({ ...validByType.rectangle, version: Number.MAX_SAFE_INTEGER + 2 })).toBe(false);
    expect(ok({ ...validByType.rectangle, versionNonce: 2 ** 60 })).toBe(false);
  });

  it("caps string lengths", () => {
    const long = (n: number) => "a".repeat(n);
    const cases: [object, string, number][] = [
      [validByType.rectangle, "id", ELEMENT_LIMITS.maxIdLength],
      [validByType.rectangle, "strokeColor", ELEMENT_LIMITS.maxColorLength],
      [validByType.rectangle, "fillColor", ELEMENT_LIMITS.maxColorLength],
      [validByType.text, "fontFamily", ELEMENT_LIMITS.maxFontFamilyLength],
    ];
    for (const [sample, field, limit] of cases) {
      expect(ok({ ...sample, [field]: long(limit) }), field).toBe(true);
      expect(ok({ ...sample, [field]: long(limit + 1) }), field).toBe(false);
    }
    expect(ok({ ...validByType.rectangle, id: "" })).toBe(false);
    const binding = (elementId: string) => ({ elementId, anchor: [0.5, 0.5] });
    expect(ok({ ...validByType.arrow, startBinding: binding(long(65)) })).toBe(false);
  });

  it("caps groupIds and points", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `g${i}`);
    expect(ok({ ...validByType.rectangle, groupIds: ids(ELEMENT_LIMITS.maxGroupIds) })).toBe(true);
    expect(ok({ ...validByType.rectangle, groupIds: ids(ELEMENT_LIMITS.maxGroupIds + 1) })).toBe(
      false,
    );
    expect(ok({ ...validByType.rectangle, groupIds: ["a".repeat(65)] })).toBe(false);
    const points = (n: number) => Array.from({ length: n }, (_, i) => [i, i]);
    expect(ok({ ...validByType.freedraw, points: points(ELEMENT_LIMITS.maxPoints) })).toBe(true);
    expect(ok({ ...validByType.freedraw, points: points(ELEMENT_LIMITS.maxPoints + 1) })).toBe(
      false,
    );
  });
});

describe("canvasElementSchema: image src", () => {
  const image = (src: unknown) => canvasElementSchema.safeParse({ ...validByType.image, src });
  const prefix = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg";

  it("checks the prefix and the signature", () => {
    expect(image(PNG_SRC).success).toBe(true);
    expect(image("data:image/jpeg;base64,iVBORw0KGgoAAAANSUhEUg==").success).toBe(false);
    expect(image("data:image/svg+xml;base64,PHN2Zz4=").success).toBe(false);
    expect(image("https://example.com/a.png").success).toBe(false);
    expect(image("javascript:alert(1)").success).toBe(false);
    expect(image("").success).toBe(false);
  });

  it("is optional", () => {
    const withoutSrc: Record<string, unknown> = { ...validByType.image };
    delete withoutSrc.src;
    expect(canvasElementSchema.safeParse(withoutSrc).success).toBe(true);
  });

  it("rejects anything that is not strict base64, anywhere in the payload", () => {
    for (const body of ["!!!!", "AA A", "A=AA", "AAAAA", "A===", "<svg"]) {
      expect(image(PNG_SRC.slice(0, -2) + "AA" + body).success).toBe(false);
    }
  });

  it("caps the length", () => {
    const max = ELEMENT_LIMITS.maxImageSrcLength;
    // The longest payload of whole base64 quads that is at most `total` characters.
    const sized = (total: number) =>
      prefix + "A".repeat(Math.floor((total - 22) / 4) * 4 - (prefix.length - 22));
    expect(image(sized(max)).success).toBe(true);
    expect(sized(max + 4).length).toBeGreaterThan(max);
    expect(image(sized(max + 4)).success).toBe(false);
  });
});
