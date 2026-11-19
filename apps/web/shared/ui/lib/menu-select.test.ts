import { describe, expect, it } from "vitest";
import { runMenuSelection } from "./menu-select";

describe("runMenuSelection", () => {
  it("runs onSelect in the same tick as the click (no await, timer or frame)", () => {
    const calls: string[] = [];
    runMenuSelection({
      focusInMenu: false,
      close: () => calls.push("close"),
      onSelect: () => calls.push("select"),
    });
    // Both ran before runMenuSelection returned: a file input's click() or the clipboard
    // write inside onSelect is still inside the user gesture.
    expect(calls).toEqual(["close", "select"]);
  });

  it("returns focus to the trigger only when the menu had keyboard focus", () => {
    const returned: boolean[] = [];
    runMenuSelection({ focusInMenu: true, close: (r) => returned.push(r) });
    runMenuSelection({ focusInMenu: false, close: (r) => returned.push(r) });
    // Mouse use (focus never entered the menu): focus stays on the canvas, so Space pans
    // and Ctrl/Cmd+C/V keep working.
    expect(returned).toEqual([true, false]);
  });

  it("closes without an action for links and other entries", () => {
    let closed = 0;
    runMenuSelection({ focusInMenu: false, close: () => closed++ });
    expect(closed).toBe(1);
  });
});
