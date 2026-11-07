import { createElement, validStylePatch } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { MIXED, getCommonStyle, styleTarget } from "./style";
import {
  FILL_COLORS,
  FONT_FAMILIES,
  FONT_SIZES,
  STROKE_COLORS,
  STROKE_STYLES,
  STROKE_WIDTHS,
  TEXT_ALIGNS,
} from "./style-options";

describe("style options (one constants file)", () => {
  it("has about 10 stroke colors and the same number of fills, with transparent first", () => {
    expect(STROKE_COLORS).toHaveLength(10);
    expect(FILL_COLORS).toHaveLength(10);
    expect(FILL_COLORS[0]?.value).toBe("transparent");
    expect(new Set(STROKE_COLORS.map((c) => c.value)).size).toBe(10);
    expect(new Set(FILL_COLORS.map((c) => c.value)).size).toBe(10);
  });

  it("every option is a valid style value with a label", () => {
    const check = (field: string, options: readonly { value: unknown; label: string }[]) => {
      for (const option of options) {
        expect(option.label).toBeTruthy();
        expect(validStylePatch({ [field]: option.value })).toEqual({ [field]: option.value });
      }
    };
    check("strokeColor", STROKE_COLORS);
    check("fillColor", FILL_COLORS);
    check("strokeWidth", STROKE_WIDTHS);
    check("strokeStyle", STROKE_STYLES);
    check("fontSize", FONT_SIZES);
    check("fontFamily", FONT_FAMILIES);
    check("textAlign", TEXT_ALIGNS);
  });

  it("uses thin, medium and thick widths and the four font sizes", () => {
    expect(STROKE_WIDTHS.map((w) => w.value)).toEqual([1, 2, 4]);
    expect(FONT_SIZES.map((s) => s.value)).toEqual([16, 20, 28, 36]);
  });
});

describe("getCommonStyle", () => {
  const rect = (extra = {}) => createElement({ type: "rectangle", ...extra });

  it("returns the shared value when every element agrees", () => {
    const style = getCommonStyle([
      rect({ strokeColor: "#e03131" }),
      rect({ strokeColor: "#e03131" }),
    ]);
    expect(style.strokeColor).toBe("#e03131");
    expect(style.opacity).toBe(100);
  });

  it("returns MIXED when elements differ", () => {
    const style = getCommonStyle([rect({ strokeWidth: 1 }), rect({ strokeWidth: 4 })]);
    expect(style.strokeWidth).toBe(MIXED);
  });

  it("only counts elements where the field applies", () => {
    const line = createElement({
      type: "line",
      points: [
        [0, 0],
        [10, 0],
      ],
      width: 10,
    });
    const filled = rect({ fillColor: "#a5d8ff" });
    // The line has no fill, so the fill is not mixed.
    expect(getCommonStyle([filled, line]).fillColor).toBe("#a5d8ff");
  });

  it("is undefined for a field that applies to none of the elements", () => {
    const line = createElement({
      type: "line",
      points: [
        [0, 0],
        [10, 0],
      ],
      width: 10,
    });
    expect(getCommonStyle([line]).fillColor).toBeUndefined();
    expect(getCommonStyle([line]).fontSize).toBeUndefined();
  });

  it("uses the defaults for text fields a shape does not have yet", () => {
    const style = getCommonStyle([rect({ text: "a" }), rect({ text: "b", fontSize: 20 })]);
    expect(style.fontSize).toBe(20);
  });
});

describe("styleTarget", () => {
  const base = { tool: "selection" as const, selectedIds: new Set<string>(), elements: new Map() };

  it("is null with nothing selected and the select or hand tool", () => {
    expect(styleTarget(base)).toBeNull();
    expect(styleTarget({ ...base, tool: "hand" })).toBeNull();
  });

  it("edits the defaults for the active draw tool", () => {
    expect(styleTarget({ ...base, tool: "ellipse" })).toEqual({
      mode: "defaults",
      types: ["ellipse"],
      showText: false,
    });
  });

  it("edits the selection when something is selected", () => {
    const r = createElement({ type: "rectangle", id: "r" });
    const l = createElement({
      type: "line",
      id: "l",
      points: [
        [0, 0],
        [1, 0],
      ],
      width: 1,
    });
    const target = styleTarget({
      ...base,
      selectedIds: new Set(["r", "l"]),
      elements: new Map<string, CanvasElement>([
        ["r", r],
        ["l", l],
      ]),
    });
    expect(target).toEqual({ mode: "selection", types: ["rectangle", "line"], showText: false });
  });

  it("shows text options for text elements and shapes holding text", () => {
    const t = createElement({ type: "text", id: "t", text: "Hi" });
    const shape = createElement({ type: "ellipse", id: "e", text: "Label" });
    const empty = createElement({ type: "ellipse", id: "x" });
    const at = (...els: ReturnType<typeof createElement>[]) =>
      styleTarget({
        ...base,
        selectedIds: new Set(els.map((el) => el.id)),
        elements: new Map(els.map((el) => [el.id, el])),
      })?.showText;
    expect(at(t)).toBe(true);
    expect(at(shape)).toBe(true);
    expect(at(empty)).toBe(false);
  });

  it("ignores deleted elements in the selection", () => {
    const r = { ...createElement({ type: "rectangle", id: "r" }), isDeleted: true };
    expect(
      styleTarget({ ...base, selectedIds: new Set(["r"]), elements: new Map([["r", r]]) }),
    ).toBeNull();
  });
});
