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
  shiftKey: false,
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

  it("uses each key + modifier combination only once", () => {
    const combos = SHORTCUTS.map((s) => `${s.mod ? "mod+" : ""}${s.shift ? "shift+" : ""}${s.key}`);
    expect(new Set(combos).size).toBe(combos.length);
  });

  it("lists undo and redo with their key combinations", () => {
    const labels = SHORTCUTS.filter(
      (s) => s.action.type === "undo" || s.action.type === "redo",
    ).map((s) => s.display);
    expect(labels).toEqual(["Ctrl/Cmd+Z", "Ctrl/Cmd+Shift+Z", "Ctrl/Cmd+Y"]);
  });

  it("lists the lock, escape and pan shortcuts for the help dialog", () => {
    expect(SHORTCUTS.map((s) => s.action.type)).toEqual(
      expect.arrayContaining(["toggleLock", "escape", "pan", "delete"]),
    );
  });
});

describe("undo and redo shortcuts", () => {
  it.each(["ctrlKey", "metaKey"] as const)("%s+Z undoes", (mod) => {
    expect(shortcutAction(key({ key: "z", [mod]: true }))).toEqual({ type: "undo" });
  });

  it.each(["ctrlKey", "metaKey"] as const)("%s+Shift+Z redoes", (mod) => {
    expect(shortcutAction(key({ key: "Z", shiftKey: true, [mod]: true }))).toEqual({
      type: "redo",
    });
  });

  it.each(["ctrlKey", "metaKey"] as const)("%s+Y redoes", (mod) => {
    expect(shortcutAction(key({ key: "y", [mod]: true }))).toEqual({ type: "redo" });
  });

  it("matches the key case-insensitively (Caps Lock)", () => {
    expect(shortcutAction(key({ key: "Z", ctrlKey: true }))).toEqual({ type: "undo" });
    expect(shortcutAction(key({ key: "Y", ctrlKey: true }))).toEqual({ type: "redo" });
  });

  it("does not fire with Alt, without Ctrl/Cmd, or with Shift+Y", () => {
    expect(shortcutAction(key({ key: "z", ctrlKey: true, altKey: true }))).toBeNull();
    expect(shortcutAction(key({ key: "z" }))).toBeNull();
    expect(shortcutAction(key({ key: "Y", ctrlKey: true, shiftKey: true }))).toBeNull();
  });

  it("modified letters never select tools", () => {
    expect(shortcutAction(key({ key: "r", ctrlKey: true }))).toBeNull();
  });
});

describe("isPanKey", () => {
  it("treats a plain Space as the pan key", () => {
    expect(isPanKey(key({ key: " ", code: "Space" }))).toBe(true);
    expect(isPanKey(key({ key: " ", code: "Space", ctrlKey: true }))).toBe(false);
    expect(isPanKey(key({ key: "h", code: "KeyH" }))).toBe(false);
  });
});
