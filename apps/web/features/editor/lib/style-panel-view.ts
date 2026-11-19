import { STYLE_FIELDS } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import type { CurrentStyle } from "../store/editor-store";
import type { Tool } from "../store/tools";
import { canGroup, canUngroup } from "./selection-actions";
import { getCommonStyle, panelValue, styleTarget, visibleFields } from "./style";
import type { CommonStyle } from "./style";

/**
 * Everything the style panel shows, as one flat object of primitives (and the MIXED
 * symbol), so a shallow compare skips re-renders when a commit changes no style value
 * (a move commits every 50 ms).
 */
export interface StylePanelView extends CommonStyle {
  /** null: the panel is hidden. */
  mode: "selection" | "defaults" | null;
  /** Visible style fields, comma separated (a string, so it compares by value). */
  fields: string;
  canGroup: boolean;
  canUngroup: boolean;
}

const HIDDEN: StylePanelView = { mode: null, fields: "", canGroup: false, canUngroup: false };

export function stylePanelView(state: {
  tool: Tool;
  selectedIds: ReadonlySet<string>;
  elements: ReadonlyMap<string, CanvasElement>;
  currentStyle: CurrentStyle;
}): StylePanelView {
  const target = styleTarget(state);
  if (!target) return HIDDEN;
  const fields = [...visibleFields(target)].join(",");
  if (target.mode === "defaults") {
    const values: Record<string, unknown> = {};
    for (const field of STYLE_FIELDS) values[field] = panelValue(field, state.currentStyle[field]);
    return {
      ...(values as CommonStyle),
      mode: "defaults",
      fields,
      canGroup: false,
      canUngroup: false,
    };
  }
  const selected: CanvasElement[] = [];
  for (const id of state.selectedIds) {
    const element = state.elements.get(id);
    if (element && !element.isDeleted) selected.push(element);
  }
  return {
    ...getCommonStyle(selected),
    mode: "selection",
    fields,
    canGroup: canGroup(state.selectedIds, state.elements),
    canUngroup: canUngroup(state.selectedIds, state.elements),
  };
}
