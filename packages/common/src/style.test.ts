import { describe, expect, it } from "vitest";
import { canvasElementSchema, elementTypeSchema } from "./element.js";
import type { CanvasElement } from "./element.js";
import { createElement } from "./element-factory.js";
import { MIN_FONT_SIZE, STYLE_FIELDS, applyStyle, styleFieldApplies } from "./style.js";

const rect = () => createElement({ type: "rectangle", id: "r", width: 100, height: 50 });
const line = () =>
  createElement({
    type: "line",
    id: "l",
    width: 100,
    points: [
      [0, 0],
      [100, 0],
    ],
  });
const text = () =>
  createElement({
    type: "text",
    id: "t",
    x: 10,
    y: 20,
    width: 120,
    height: 25,
    fontSize: 20,
    text: "Hi",
  });

describe("styleFieldApplies", () => {
  it("lists exactly the 8 style fields", () => {
    expect([...STYLE_FIELDS].sort()).toEqual(
      [
        "fillColor",
        "fontFamily",
        "fontSize",
        "opacity",
        "strokeColor",
        "strokeStyle",
        "strokeWidth",
        "textAlign",
      ].sort(),
    );
  });

  it("closed shapes take every field", () => {
    for (const type of ["rectangle", "diamond", "ellipse"] as const) {
      for (const field of STYLE_FIELDS) expect(styleFieldApplies(type, field)).toBe(true);
    }
  });

  it("text takes stroke color, opacity and the font fields only", () => {
    const fields = STYLE_FIELDS.filter((f) => styleFieldApplies("text", f));
    expect(fields.sort()).toEqual([
      "fontFamily",
      "fontSize",
      "opacity",
      "strokeColor",
      "textAlign",
    ]);
  });

  it("lines have no fill and no font; arrows have fonts for their label", () => {
    expect(styleFieldApplies("line", "fillColor")).toBe(false);
    expect(styleFieldApplies("line", "fontSize")).toBe(false);
    expect(styleFieldApplies("arrow", "fillColor")).toBe(false);
    expect(styleFieldApplies("arrow", "fontSize")).toBe(true);
    expect(styleFieldApplies("freedraw", "strokeWidth")).toBe(true);
    expect(styleFieldApplies("freedraw", "fontSize")).toBe(false);
  });

  it("images take opacity only", () => {
    expect(STYLE_FIELDS.filter((f) => styleFieldApplies("image", f))).toEqual(["opacity"]);
  });

  it("has a rule for every element type", () => {
    for (const type of elementTypeSchema.options)
      expect(styleFieldApplies(type, "opacity")).toBe(true);
  });
});

describe("applyStyle", () => {
  it("returns changed copies and leaves the input unchanged", () => {
    const r = rect();
    const snapshot = JSON.stringify(r);
    const [changed] = applyStyle([r], { strokeColor: "#e03131" });
    expect(changed).not.toBe(r);
    expect(changed).toMatchObject({ id: "r", strokeColor: "#e03131", version: r.version });
    expect(JSON.stringify(r)).toBe(snapshot);
  });

  it("returns only the elements that actually change", () => {
    const a = { ...rect(), id: "a", strokeColor: "#e03131" };
    const b = { ...rect(), id: "b" };
    expect(applyStyle([a, b], { strokeColor: "#e03131" }).map((el) => el.id)).toEqual(["b"]);
    expect(applyStyle([a], { strokeColor: "#e03131" })).toEqual([]);
    expect(applyStyle([a, b], {})).toEqual([]);
  });

  it("only touches the allowed style fields", () => {
    const r = rect();
    const patch = {
      opacity: 50,
      x: 999,
      id: "hacked",
      version: 99,
      roundness: 30,
      isDeleted: true,
    } as never;
    const [changed] = applyStyle([r], patch);
    expect(changed).toMatchObject({
      opacity: 50,
      x: r.x,
      id: "r",
      version: r.version,
      roundness: null,
      isDeleted: false,
    });
  });

  it("applies each field only where it means something", () => {
    const changed = applyStyle([rect(), line(), text()], {
      fillColor: "#ffc9c9",
      fontSize: 28,
      strokeWidth: 4,
    });
    const byId = Object.fromEntries(changed.map((el) => [el.id, el]));
    expect(byId.r).toMatchObject({ fillColor: "#ffc9c9", fontSize: 28, strokeWidth: 4 });
    expect(byId.l).toMatchObject({ strokeWidth: 4 });
    expect(byId.l).not.toHaveProperty("fontSize");
    expect(byId.l?.fillColor).toBe("transparent");
    expect(byId.t).toMatchObject({ fontSize: 28 });
    expect(byId.t?.strokeWidth).toBe(2);
    expect(byId.t?.fillColor).toBe("transparent");
  });

  it("ignores invalid values and keeps the valid ones in the same patch", () => {
    const r = rect();
    expect(applyStyle([r], { opacity: 150 })).toEqual([]);
    expect(applyStyle([r], { strokeWidth: 0 })).toEqual([]);
    expect(applyStyle([r], { strokeColor: "transparent" })).toEqual([]);
    expect(applyStyle([r], { strokeStyle: "wavy" } as never)).toEqual([]);
    expect(applyStyle([r], { fontSize: MIN_FONT_SIZE - 1 })).toEqual([]);
    const [changed] = applyStyle([r], { opacity: 150, strokeStyle: "dashed" } as never);
    expect(changed).toMatchObject({ opacity: 100, strokeStyle: "dashed" });
  });

  it("allows a transparent fill", () => {
    const filled = { ...rect(), fillColor: "#a5d8ff" };
    expect(applyStyle([filled], { fillColor: "transparent" })[0]?.fillColor).toBe("transparent");
  });

  it("skips tombstones", () => {
    expect(applyStyle([{ ...rect(), isDeleted: true }], { strokeColor: "#e03131" })).toEqual([]);
  });

  it("every result is still a valid element", () => {
    const all: CanvasElement[] = elementTypeSchema.options.map((type) => createElement({ type }));
    const changed = applyStyle(all, {
      strokeColor: "#1971c2",
      fillColor: "#a5d8ff",
      strokeWidth: 4,
      strokeStyle: "dotted",
      opacity: 60,
      fontSize: 36,
      fontFamily: "Georgia, serif",
      textAlign: "right",
    });
    for (const el of changed) expect(canvasElementSchema.safeParse(el).success).toBe(true);
  });
});

describe("applyStyle: font size on text elements", () => {
  it("scales width and height by the font-size ratio, keeping the top-left", () => {
    const [changed] = applyStyle([text()], { fontSize: 40 });
    expect(changed).toMatchObject({ x: 10, y: 20, width: 240, height: 50, fontSize: 40 });
  });

  it("uses the default size (20) when the text has no fontSize yet", () => {
    const t = { ...text() };
    delete (t as { fontSize?: number }).fontSize;
    const [changed] = applyStyle([t], { fontSize: 10 });
    expect(changed).toMatchObject({ width: 60, height: 12.5, fontSize: 10 });
  });

  it("does not resize shapes holding text (the text re-wraps inside them)", () => {
    const shape = { ...rect(), text: "Inside" };
    const [changed] = applyStyle([shape], { fontSize: 40 });
    expect(changed).toMatchObject({ width: 100, height: 50, fontSize: 40 });
  });

  it("a font family change keeps the size for now", () => {
    const [changed] = applyStyle([text()], { fontFamily: "Georgia, serif" });
    expect(changed).toMatchObject({ width: 120, height: 25, fontFamily: "Georgia, serif" });
  });
});
