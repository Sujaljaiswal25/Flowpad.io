import { describe, expect, it } from "vitest";
import { TOOLBAR_TOOLS, TOOLS } from "../store/tools";
import { canvasCursor, effectiveRole, handlesShown, toolbarTools } from "./read-only-ui";
import type { CursorInput } from "./read-only-ui";

describe("effectiveRole", () => {
  it("the page's first GET is used only until the store has a role from the server", () => {
    expect(effectiveRole("OWNER", null)).toBe("OWNER");
    // room_state or role_changed always wins over the stale page role.
    expect(effectiveRole("EDITOR", "VIEWER")).toBe("VIEWER");
    expect(effectiveRole("VIEWER", "EDITOR")).toBe("EDITOR");
    expect(effectiveRole("OWNER", "OWNER")).toBe("OWNER");
  });
});

describe("toolbarTools", () => {
  it("all toolbar tools for editors, only select, hand and laser for viewers", () => {
    expect(toolbarTools(true)).toEqual(TOOLBAR_TOOLS);
    expect(toolbarTools(false)).toEqual(["selection", "hand", "laser"]);
  });
});

describe("handlesShown (Transformer and endpoint handles)", () => {
  const base = { tool: "selection", moving: false, editingText: false, selectedCount: 1 } as const;

  it("shows them for an editor with a selection and the select tool", () => {
    expect(handlesShown({ ...base, canEdit: true })).toBe(true);
    expect(handlesShown({ ...base, canEdit: true, moving: true })).toBe(false);
    expect(handlesShown({ ...base, canEdit: true, selectedCount: 0 })).toBe(false);
  });

  it("never for a viewer", () => {
    expect(handlesShown({ ...base, canEdit: false })).toBe(false);
    expect(handlesShown({ ...base, canEdit: false, selectedCount: 5 })).toBe(false);
  });
});

describe("canvasCursor", () => {
  const idle: Omit<CursorInput, "tool" | "canEdit"> = {
    panning: false,
    spaceHeld: false,
    moving: false,
    duplicating: false,
    hovering: false,
    altHeld: false,
  };

  it("an editor gets draw, text, move and copy cursors", () => {
    expect(canvasCursor({ ...idle, tool: "rectangle", canEdit: true })).toBe("crosshair");
    expect(canvasCursor({ ...idle, tool: "text", canEdit: true })).toBe("text");
    expect(canvasCursor({ ...idle, tool: "selection", canEdit: true, hovering: true })).toBe(
      "move",
    );
    expect(
      canvasCursor({ ...idle, tool: "selection", canEdit: true, hovering: true, altHeld: true }),
    ).toBe("copy");
  });

  it("a viewer never sees a draw or move state, whatever the state says", () => {
    const states: Partial<CursorInput>[] = [
      {},
      { hovering: true },
      { hovering: true, altHeld: true },
      { moving: true },
      { duplicating: true },
    ];
    for (const tool of TOOLS.filter((t) => t !== "laser")) {
      for (const state of states) {
        const cursor = canvasCursor({ ...idle, ...state, tool, canEdit: false });
        expect(["default", "grab"]).toContain(cursor);
      }
    }
    expect(canvasCursor({ ...idle, tool: "hand", canEdit: false })).toBe("grab");
    expect(canvasCursor({ ...idle, tool: "selection", canEdit: false, panning: true })).toBe(
      "grabbing",
    );
  });

  it("the laser pointer shows a crosshair for editors and viewers; panning still wins", () => {
    for (const canEdit of [true, false]) {
      expect(canvasCursor({ ...idle, tool: "laser", canEdit })).toBe("crosshair");
      expect(canvasCursor({ ...idle, tool: "laser", canEdit, hovering: true })).toBe("crosshair");
      expect(canvasCursor({ ...idle, tool: "laser", canEdit, spaceHeld: true })).toBe("grab");
      expect(canvasCursor({ ...idle, tool: "laser", canEdit, panning: true })).toBe("grabbing");
    }
  });
});
