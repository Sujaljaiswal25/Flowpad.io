import { describe, expect, it } from "vitest";
import { TOOLBAR_TOOLS } from "../store/tools";
import { SHORTCUTS, isPanKey, shortcutAction } from "./shortcuts";
import type { KeyInput } from "./shortcuts";

const key = (input: Partial<KeyInput>): KeyInput => ({
  key: "",
  code: "",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...input,
});

describe("shortcutAction", () => {
  it.each([
    ["v", "selection"],
    ["h", "hand"],
    ["r", "rectangle"],
    ["d", "diamond"],
    ["o", "ellipse"],
    ["a", "arrow"],
    ["l", "line"],
  ] as const)("%s selects the %s tool", (k, tool) => {
    expect(shortcutAction(key({ key: k }))).toEqual({ type: "tool", tool });
    expect(shortcutAction(key({ key: k.toUpperCase() }))).toEqual({ type: "tool", tool });
  });

  it("Delete and Backspace delete the selection", () => {
    expect(shortcutAction(key({ key: "Delete" }))).toEqual({ type: "delete" });
    expect(shortcutAction(key({ key: "Backspace" }))).toEqual({ type: "delete" });
    expect(shortcutAction(key({ key: "Backspace", ctrlKey: true }))).toBeNull();
  });

  it("Q toggles the tool lock and Escape goes back to select", () => {
    expect(shortcutAction(key({ key: "q" }))).toEqual({ type: "toggleLock" });
    expect(shortcutAction(key({ key: "Escape" }))).toEqual({ type: "escape" });
  });

  it.each(["ctrlKey", "metaKey", "altKey"] as const)(
    "never fires with %s held (Ctrl+A, Ctrl+D, Ctrl+V stay free)",
    (mod) => {
      for (const k of ["a", "d", "v", "r", "q", "Escape"]) {
        expect(shortcutAction(key({ key: k, [mod]: true }))).toBeNull();
      }
    },
  );

  it("ignores keys that are not in the map", () => {
    expect(shortcutAction(key({ key: "x" }))).toBeNull();
    expect(shortcutAction(key({ key: "Enter" }))).toBeNull();
  });
});

describe("SHORTCUTS", () => {
  it("has a shortcut and a label for every toolbar tool", () => {
    for (const tool of TOOLBAR_TOOLS) {
      const entry = SHORTCUTS.find((s) => s.action.type === "tool" && s.action.tool === tool);
      expect(entry?.label).toBeTruthy();
    }
  });

  it("uses each key only once", () => {
    const keys = SHORTCUTS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("lists the lock, escape and pan shortcuts for the help dialog", () => {
    expect(SHORTCUTS.map((s) => s.action.type)).toEqual(
      expect.arrayContaining(["toggleLock", "escape", "pan", "delete"]),
    );
  });
});

describe("isPanKey", () => {
  it("treats a plain Space as the pan key", () => {
    expect(isPanKey(key({ key: " ", code: "Space" }))).toBe(true);
    expect(isPanKey(key({ key: " ", code: "Space", ctrlKey: true }))).toBe(false);
    expect(isPanKey(key({ key: "h", code: "KeyH" }))).toBe(false);
  });
});
