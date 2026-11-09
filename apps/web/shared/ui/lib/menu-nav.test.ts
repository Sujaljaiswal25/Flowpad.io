import { describe, expect, it } from "vitest";
import { firstFocusable, lastFocusable, nextMenuIndex, nextRadioIndex } from "./menu-nav";

// true = focusable item; false = separator or disabled item.
const ITEMS = [true, false, true, true, false];

describe("nextMenuIndex", () => {
  it("ArrowDown moves to the next focusable item, skipping disabled items and separators", () => {
    expect(nextMenuIndex(ITEMS, 0, "ArrowDown")).toBe(2);
    expect(nextMenuIndex(ITEMS, 2, "ArrowDown")).toBe(3);
  });

  it("ArrowDown wraps from the last focusable item to the first", () => {
    expect(nextMenuIndex(ITEMS, 3, "ArrowDown")).toBe(0);
  });

  it("ArrowUp moves to the previous focusable item and wraps to the last", () => {
    expect(nextMenuIndex(ITEMS, 3, "ArrowUp")).toBe(2);
    expect(nextMenuIndex(ITEMS, 2, "ArrowUp")).toBe(0);
    expect(nextMenuIndex(ITEMS, 0, "ArrowUp")).toBe(3);
  });

  it("with nothing focused, ArrowDown goes to the first and ArrowUp to the last", () => {
    expect(nextMenuIndex(ITEMS, -1, "ArrowDown")).toBe(0);
    expect(nextMenuIndex(ITEMS, -1, "ArrowUp")).toBe(3);
  });

  it("Home and End go to the first and last focusable item", () => {
    expect(nextMenuIndex(ITEMS, 3, "Home")).toBe(0);
    expect(nextMenuIndex(ITEMS, 0, "End")).toBe(3);
    expect(nextMenuIndex([false, true, true, false], 2, "Home")).toBe(1);
    expect(nextMenuIndex([false, true, true, false], 1, "End")).toBe(2);
  });

  it("returns -1 when no item can take focus", () => {
    expect(nextMenuIndex([false, false], 0, "ArrowDown")).toBe(-1);
    expect(nextMenuIndex([], -1, "Home")).toBe(-1);
  });

  it("stays on a single focusable item", () => {
    expect(nextMenuIndex([false, true, false], 1, "ArrowDown")).toBe(1);
    expect(nextMenuIndex([false, true, false], 1, "ArrowUp")).toBe(1);
  });

  it("starts from a current index that points at a disabled item", () => {
    expect(nextMenuIndex(ITEMS, 1, "ArrowDown")).toBe(2);
    expect(nextMenuIndex(ITEMS, 1, "ArrowUp")).toBe(0);
  });

  it("returns null for keys that are not menu navigation (the caller does not preventDefault)", () => {
    for (const key of ["Enter", " ", "Tab", "a", "ArrowLeft", "ArrowRight", "Escape"]) {
      expect(nextMenuIndex(ITEMS, 0, key)).toBeNull();
    }
  });
});

describe("firstFocusable / lastFocusable", () => {
  it("finds the ends, or -1", () => {
    expect(firstFocusable([false, true, true])).toBe(1);
    expect(lastFocusable([true, true, false])).toBe(1);
    expect(firstFocusable([false])).toBe(-1);
    expect(lastFocusable([])).toBe(-1);
  });
});

// A menu with a radio row: item, [radio, radio, radio] (group 0), separator, item.
const ROW_GROUPS = [null, 0, 0, 0, null, null];
const ROW_FOCUSABLE = [true, true, true, true, false, true];

describe("nextRadioIndex", () => {
  it("ArrowRight and ArrowLeft move within the radio row and wrap", () => {
    expect(nextRadioIndex(ROW_GROUPS, ROW_FOCUSABLE, 1, "ArrowRight")).toBe(2);
    expect(nextRadioIndex(ROW_GROUPS, ROW_FOCUSABLE, 3, "ArrowRight")).toBe(1);
    expect(nextRadioIndex(ROW_GROUPS, ROW_FOCUSABLE, 1, "ArrowLeft")).toBe(3);
    expect(nextRadioIndex(ROW_GROUPS, ROW_FOCUSABLE, 3, "ArrowLeft")).toBe(2);
  });

  it("skips disabled radios in the row", () => {
    expect(
      nextRadioIndex(ROW_GROUPS, [true, true, false, true, false, true], 1, "ArrowRight"),
    ).toBe(3);
  });

  it("is null outside a radio row, for other keys, and with nothing focused", () => {
    expect(nextRadioIndex(ROW_GROUPS, ROW_FOCUSABLE, 0, "ArrowRight")).toBeNull();
    expect(nextRadioIndex(ROW_GROUPS, ROW_FOCUSABLE, 5, "ArrowLeft")).toBeNull();
    expect(nextRadioIndex(ROW_GROUPS, ROW_FOCUSABLE, 2, "ArrowDown")).toBeNull();
    expect(nextRadioIndex(ROW_GROUPS, ROW_FOCUSABLE, -1, "ArrowRight")).toBeNull();
  });

  it("never leaves its own row when there are two", () => {
    const groups = [0, 0, 1, 1];
    expect(nextRadioIndex(groups, [true, true, true, true], 1, "ArrowRight")).toBe(0);
    expect(nextRadioIndex(groups, [true, true, true, true], 2, "ArrowLeft")).toBe(3);
  });
});

describe("nextMenuIndex with a radio row", () => {
  it("ArrowDown and ArrowUp treat each radio as a menu item", () => {
    expect(nextMenuIndex(ROW_FOCUSABLE, 0, "ArrowDown")).toBe(1);
    expect(nextMenuIndex(ROW_FOCUSABLE, 3, "ArrowDown")).toBe(5);
    expect(nextMenuIndex(ROW_FOCUSABLE, 5, "ArrowUp")).toBe(3);
  });
});
