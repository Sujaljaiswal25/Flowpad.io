import { createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it, vi } from "vitest";
import { strokeProps, textProps, visibleInZOrder } from "../lib/element-props";
import { themeColor } from "../lib/theme-color";
import { getCanvasTheme } from "@/shared/theme";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { fakeMeasure } from "@/shared/test/fake-measure";
import type { ResolvedTheme } from "@/shared/ui/lib/theme-cookie";
import { createEditorStore } from "./editor-store";

// Rule U2: a theme only changes how colors are DRAWN. Switching it must not touch element
// data, call commit(), send anything to the adapter or record history.

function fakeAdapter() {
  const sendElements = vi.fn<(elements: CanvasElement[]) => void>();
  const adapter: SyncAdapter = {
    status: "saved",
    load: async () => [],
    sendElements,
    subscribeStatus: () => () => {},
    dispose: () => {},
  };
  return { adapter, sendElements };
}

/** Everything the renderers compute from element data for one theme (what a switch redraws). */
function drawScene(elements: ReadonlyMap<string, CanvasElement>, theme: ResolvedTheme) {
  const chrome = getCanvasTheme(theme);
  return visibleInZOrder(elements).map((element) => ({
    ...strokeProps(element, theme),
    text: textProps(element, "center", theme).fill,
    label: chrome.arrowLabelBackground,
  }));
}

describe("switching the render theme", () => {
  it("changes no element, commits nothing, sends nothing and records no history", () => {
    const { adapter, sendElements } = fakeAdapter();
    const store = createEditorStore(adapter, { measureText: fakeMeasure });
    const scene = [
      createElement({ type: "rectangle", strokeColor: "#1e1e1e", fillColor: "#a5d8ff" }),
      createElement({ type: "arrow", strokeColor: "#e03131", text: "label" }),
      createElement({ type: "text", strokeColor: "#1e1e1e", text: "hello" }),
    ];
    store.getState().hydrate(scene);
    // One real edit, so history has an entry whose identity we can check.
    const first = store.getState().elements.get(scene[0]!.id)!;
    store.getState().commit([{ ...first, x: first.x + 10 }], { history: true });
    sendElements.mockClear();

    const before = store.getState();
    const snapshot = structuredClone([...before.elements.values()]);
    const commit = vi.spyOn(before, "commit");
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    const light = drawScene(before.elements, "light");
    const dark = drawScene(before.elements, "dark");
    const lightAgain = drawScene(before.elements, "light");

    expect(dark).not.toEqual(light);
    expect(lightAgain).toEqual(light);
    expect(dark.map((d) => d.stroke)).toContain(themeColor("#1e1e1e", "dark"));

    const after = store.getState();
    expect(after).toBe(before);
    expect(after.elements).toBe(before.elements);
    expect([...after.elements.values()]).toEqual(snapshot);
    expect(after.history).toBe(before.history);
    expect(commit).not.toHaveBeenCalled();
    expect(sendElements).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });
});
