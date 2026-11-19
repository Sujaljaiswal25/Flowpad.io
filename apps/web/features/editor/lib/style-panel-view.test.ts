import { createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { shallow } from "zustand/shallow";
import { DEFAULT_STYLE } from "../store/editor-store";
import type { CurrentStyle } from "../store/editor-store";
import type { Tool } from "../store/tools";
import { MIXED } from "./style";
import { stylePanelView } from "./style-panel-view";

const rect = (id: string, extra: Partial<CanvasElement> = {}): CanvasElement =>
  ({
    ...createElement({ type: "rectangle", x: 0, y: 0, width: 10, height: 10 }),
    id,
    ...extra,
  }) as CanvasElement;

const state = (
  elements: CanvasElement[],
  selected: string[],
  tool: Tool = "selection",
  currentStyle: CurrentStyle = DEFAULT_STYLE,
) => ({
  tool,
  selectedIds: new Set(selected),
  elements: new Map(elements.map((el) => [el.id, el])),
  currentStyle,
});

describe("stylePanelView", () => {
  it("is hidden with no selection and no draw tool", () => {
    expect(stylePanelView(state([rect("a")], [])).mode).toBeNull();
  });

  it("shows the defaults for a draw tool", () => {
    const view = stylePanelView(state([], [], "rectangle"));
    expect(view.mode).toBe("defaults");
    expect(view.strokeColor).toBe(DEFAULT_STYLE.strokeColor);
    expect(view.fields).toContain("fillColor");
    expect(view.fields).not.toContain("fontSize");
  });

  it("shows Corners for the rectangle tool and Arrowheads for the arrow tool, as choices", () => {
    const rectangle = stylePanelView(state([], [], "rectangle"));
    expect(rectangle.fields.split(",")).toContain("roundness");
    expect(rectangle.fields).not.toContain("Arrowhead");
    expect(rectangle.roundness).toBe("sharp");

    const arrow = stylePanelView(state([], [], "arrow"));
    expect(arrow.fields).not.toContain("roundness");
    expect(arrow.startArrowhead).toBe("none");
    expect(arrow.endArrowhead).toBe("arrow");

    for (const tool of ["line", "ellipse", "diamond", "freedraw"] as const) {
      const view = stylePanelView(state([], [], tool));
      expect(view.fields).not.toContain("roundness");
      expect(view.fields).not.toContain("Arrowhead");
    }

    const pill = { ...DEFAULT_STYLE, roundness: 10_000_000 };
    expect(stylePanelView(state([], [], "rectangle", pill)).roundness).toBe("pill");
  });

  it("shows common values and MIXED for a selection", () => {
    const view = stylePanelView(
      state(
        [rect("a", { strokeColor: "#e03131" }), rect("b", { strokeColor: "#1971c2" })],
        ["a", "b"],
      ),
    );
    expect(view.mode).toBe("selection");
    expect(view.strokeColor).toBe(MIXED);
    expect(view.opacity).toBe(100);
    expect(view.canGroup).toBe(true);
    expect(view.canUngroup).toBe(false);
  });

  it("stays shallow-equal when a commit changes no style value (a move)", () => {
    const a = rect("a");
    const before = stylePanelView(state([a, rect("b")], ["a", "b"]));
    const moved = { ...a, x: 50, y: 70, version: a.version + 1 };
    const after = stylePanelView(state([moved, rect("b")], ["a", "b"]));
    expect(shallow(before, after)).toBe(true);
  });

  it("changes when a style value changes", () => {
    const a = rect("a");
    const before = stylePanelView(state([a], ["a"]));
    const after = stylePanelView(state([{ ...a, opacity: 40 }], ["a"]));
    expect(shallow(before, after)).toBe(false);
  });
});
