import { afterEach, describe, expect, it, vi } from "vitest";
import { TOOLBAR_TOOLS } from "../store/tools";
import {
  SHORTCUTS,
  isPanKey,
  isTypingTarget,
  shortcutAction,
  shortcutAllowed,
  shortcutKeys,
  shortcutKeysFor,
} from "./shortcuts";
import type { ShortcutAction } from "./shortcuts";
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
    ["t", "text"],
    ["p", "freedraw"],
    ["e", "eraser"],
    ["k", "laser"],
  ] as const)("%s selects the %s tool", (k, tool) => {
    expect(shortcutAction(key({ key: k }))).toEqual({ type: "tool", tool });
    expect(shortcutAction(key({ key: k.toUpperCase() }))).toEqual({ type: "tool", tool });
  });

  it("Delete and Backspace delete the selection", () => {
    expect(shortcutAction(key({ key: "Delete" }))).toEqual({ type: "delete" });
    expect(shortcutAction(key({ key: "Backspace" }))).toEqual({ type: "delete" });
    expect(shortcutAction(key({ key: "Backspace", ctrlKey: true }))).toBeNull();
  });

  it("Escape always cancels, even with Alt (Alt-drag), Shift, Ctrl or Cmd held", () => {
    for (const mod of ["altKey", "shiftKey", "ctrlKey", "metaKey"] as const) {
      expect(shortcutAction(key({ key: "Escape", [mod]: true }))).toEqual({ type: "escape" });
    }
  });

  it("Q toggles the tool lock and Escape goes back to select", () => {
    expect(shortcutAction(key({ key: "q" }))).toEqual({ type: "toggleLock" });
    expect(shortcutAction(key({ key: "Escape" }))).toEqual({ type: "escape" });
  });

  it.each(["ctrlKey", "metaKey", "altKey"] as const)(
    "single-key shortcuts never fire with %s held (Ctrl+A stays free; Ctrl+R is not the rectangle)",
    (mod) => {
      for (const k of ["a", "r", "q", "e", "Delete"]) {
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

describe("help shortcut (?)", () => {
  it("Shift+/ produces key ? with shiftKey true and still opens help (most layouts need Shift)", () => {
    expect(shortcutAction(key({ key: "?", code: "Slash", shiftKey: true }))).toEqual({
      type: "help",
    });
  });

  it("also matches ? without Shift (layouts with a direct ? key)", () => {
    expect(shortcutAction(key({ key: "?" }))).toEqual({ type: "help" });
  });

  it.each(["ctrlKey", "metaKey", "altKey"] as const)("never fires with %s held", (mod) => {
    expect(shortcutAction(key({ key: "?", shiftKey: true, [mod]: true }))).toBeNull();
  });

  it("is matched by event.key, not by the physical key", () => {
    expect(shortcutAction(key({ key: "/", code: "Slash" }))).toBeNull();
    expect(shortcutAction(key({ key: "?", code: "KeyQ", shiftKey: true }))).toEqual({
      type: "help",
    });
  });

  it("is allowed for viewers too (it changes nothing)", () => {
    expect(shortcutAllowed({ type: "help" }, false)).toBe(true);
    expect(shortcutAllowed({ type: "help" }, true)).toBe(true);
  });

  it("has a display and a label for the dialog and the menu hint", () => {
    expect(shortcutKeysFor({ type: "help" })).toEqual(["?"]);
    expect(SHORTCUTS.find((s) => s.action.type === "help")?.label).toBe("Keyboard shortcuts");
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

describe("shortcutKeys (tooltip hints from SHORTCUTS)", () => {
  it("splits the first entry's display into keys", () => {
    expect(shortcutKeys("undo")).toEqual(["Ctrl/Cmd", "Z"]);
    expect(shortcutKeys("redo")).toEqual(["Ctrl/Cmd", "Shift", "Z"]);
    expect(shortcutKeys("toggleLock")).toEqual(["Q"]);
  });

  it("follows SHORTCUTS instead of retyping the keys", () => {
    const undo = SHORTCUTS.find((s) => s.action.type === "undo");
    expect(shortcutKeys("undo").join("+")).toBe(undo?.display);
  });

  it("returns no keys for an action without a shortcut", () => {
    expect(shortcutKeys("nope" as ShortcutAction["type"])).toEqual([]);
  });
});

describe("shortcutKeysFor (one exact action, for the style panel buttons)", () => {
  it("matches the layer order placement, not just the action type", () => {
    expect(shortcutKeysFor({ type: "order", placement: "front" })).toEqual([
      "Ctrl/Cmd",
      "Shift",
      "]",
    ]);
    expect(shortcutKeysFor({ type: "order", placement: "back" })).toEqual([
      "Ctrl/Cmd",
      "Shift",
      "[",
    ]);
    expect(shortcutKeysFor({ type: "order", placement: "forward" })).toEqual(["Ctrl/Cmd", "]"]);
    expect(shortcutKeysFor({ type: "order", placement: "backward" })).toEqual(["Ctrl/Cmd", "["]);
  });

  it("matches the clipboard operation, not just the action type (Copy, Cut and Paste differ)", () => {
    expect(shortcutKeysFor({ type: "clipboard", op: "copy" })).toEqual(["Ctrl/Cmd", "C"]);
    expect(shortcutKeysFor({ type: "clipboard", op: "cut" })).toEqual(["Ctrl/Cmd", "X"]);
    expect(shortcutKeysFor({ type: "clipboard", op: "paste" })).toEqual(["Ctrl/Cmd", "V"]);
  });

  it("reads duplicate, delete, group and ungroup from SHORTCUTS", () => {
    for (const action of [
      { type: "duplicate" },
      { type: "delete" },
      { type: "group" },
      { type: "ungroup" },
    ] as const) {
      const entry = SHORTCUTS.find((s) => s.action.type === action.type);
      expect(shortcutKeysFor(action).join("+")).toBe(entry?.display);
    }
  });

  it("returns no keys for an action without a shortcut", () => {
    expect(shortcutKeysFor({ type: "nope" } as unknown as ShortcutAction)).toEqual([]);
  });
});

describe("edit shortcuts: duplicate, layer order, groups, clipboard", () => {
  it.each(["ctrlKey", "metaKey"] as const)("%s+D duplicates", (mod) => {
    expect(shortcutAction(key({ key: "d", [mod]: true }))).toEqual({ type: "duplicate" });
  });

  it("Ctrl+] / Ctrl+[ move forward and backward", () => {
    expect(shortcutAction(key({ key: "]", ctrlKey: true }))).toEqual({
      type: "order",
      placement: "forward",
    });
    expect(shortcutAction(key({ key: "[", metaKey: true }))).toEqual({
      type: "order",
      placement: "backward",
    });
  });

  it("Ctrl+Shift+] / [ move to front and back, also when Shift turns them into } and {", () => {
    expect(
      shortcutAction(key({ key: "}", code: "BracketRight", ctrlKey: true, shiftKey: true })),
    ).toEqual({
      type: "order",
      placement: "front",
    });
    expect(
      shortcutAction(key({ key: "{", code: "BracketLeft", ctrlKey: true, shiftKey: true })),
    ).toEqual({
      type: "order",
      placement: "back",
    });
    expect(shortcutAction(key({ key: "]", ctrlKey: true, shiftKey: true }))).toEqual({
      type: "order",
      placement: "front",
    });
  });

  it("falls back to the physical bracket keys when the layout reports another character", () => {
    expect(shortcutAction(key({ key: "+", code: "BracketRight", ctrlKey: true }))).toEqual({
      type: "order",
      placement: "forward",
    });
  });

  it("Ctrl+G groups and Ctrl+Shift+G ungroups", () => {
    expect(shortcutAction(key({ key: "g", ctrlKey: true }))).toEqual({ type: "group" });
    expect(shortcutAction(key({ key: "G", ctrlKey: true, shiftKey: true }))).toEqual({
      type: "ungroup",
    });
  });

  it("copy, cut and paste are listed but handled by the native clipboard events", () => {
    expect(shortcutAction(key({ key: "c", ctrlKey: true }))).toEqual({
      type: "clipboard",
      op: "copy",
    });
    expect(shortcutAction(key({ key: "x", metaKey: true }))).toEqual({
      type: "clipboard",
      op: "cut",
    });
    expect(shortcutAction(key({ key: "v", ctrlKey: true }))).toEqual({
      type: "clipboard",
      op: "paste",
    });
    const labels = SHORTCUTS.filter((s) => s.action.type === "clipboard").map((s) => s.label);
    expect(labels).toEqual(["Copy", "Cut", "Paste"]);
  });

  it("plain letters still pick tools (D is the diamond, G is nothing)", () => {
    expect(shortcutAction(key({ key: "d" }))).toEqual({ type: "tool", tool: "diamond" });
    expect(shortcutAction(key({ key: "g" }))).toBeNull();
  });
});

describe("file shortcuts", () => {
  it("Ctrl/Cmd+S saves and Ctrl/Cmd+O opens a JSON file, case-insensitively", () => {
    expect(shortcutAction(key({ key: "s", ctrlKey: true }))).toEqual({ type: "saveFile" });
    expect(shortcutAction(key({ key: "S", metaKey: true }))).toEqual({ type: "saveFile" });
    expect(shortcutAction(key({ key: "o", ctrlKey: true }))).toEqual({ type: "openFile" });
    expect(shortcutAction(key({ key: "O", metaKey: true }))).toEqual({ type: "openFile" });
  });

  it("plain O is still the ellipse; Alt or Shift with S do not save", () => {
    expect(shortcutAction(key({ key: "o" }))).toEqual({ type: "tool", tool: "ellipse" });
    expect(shortcutAction(key({ key: "s", ctrlKey: true, altKey: true }))).toBeNull();
    expect(shortcutAction(key({ key: "s", ctrlKey: true, shiftKey: true }))).toBeNull();
  });
});

describe("isPanKey", () => {
  it("treats a plain Space as the pan key", () => {
    expect(isPanKey(key({ key: " ", code: "Space" }))).toBe(true);
    expect(isPanKey(key({ key: " ", code: "Space", ctrlKey: true }))).toBe(false);
    expect(isPanKey(key({ key: "h", code: "KeyH" }))).toBe(false);
  });
});

describe("shortcutAllowed (per role)", () => {
  const allActions = (): ShortcutAction[] => SHORTCUTS.map((s) => s.action);

  it("an editor (or guest) can use every shortcut", () => {
    for (const action of allActions()) expect(shortcutAllowed(action, true)).toBe(true);
  });

  it("a viewer keeps only select, hand, laser, Escape, pan, copy, save and help", () => {
    const allowed = SHORTCUTS.filter((s) => shortcutAllowed(s.action, false)).map((s) => s.display);
    expect(allowed).toEqual(["V", "H", "K", "Esc", "Space", "Ctrl/Cmd+C", "Ctrl/Cmd+S", "?"]);
  });

  it("a viewer can pick the laser pointer: it changes nothing", () => {
    expect(shortcutAllowed({ type: "tool", tool: "laser" }, false)).toBe(true);
  });

  it.each([
    ["delete", { type: "delete" }],
    ["undo", { type: "undo" }],
    ["redo", { type: "redo" }],
    ["duplicate", { type: "duplicate" }],
    ["order", { type: "order", placement: "front" }],
    ["group", { type: "group" }],
    ["ungroup", { type: "ungroup" }],
    ["cut", { type: "clipboard", op: "cut" }],
    ["paste", { type: "clipboard", op: "paste" }],
    ["open file", { type: "openFile" }],
    ["lock", { type: "toggleLock" }],
    ["rectangle", { type: "tool", tool: "rectangle" }],
    ["eraser", { type: "tool", tool: "eraser" }],
    ["text", { type: "tool", tool: "text" }],
  ] as [string, ShortcutAction][])("a viewer cannot use %s", (_name, action) => {
    expect(shortcutAllowed(action, false)).toBe(false);
  });
});

// Every keydown and clipboard handler that acts on the canvas (useShortcuts: tools, Space,
// Delete, Backspace, undo/redo, Escape; useClipboard: copy, cut, paste; MainMenu: save,
// open) returns early on isTypingTarget, so typing in a field (the AI panel's textarea)
// never triggers them. Unit tests run without a DOM: these stand-ins are the classes it checks.
describe("isTypingTarget", () => {
  class FakeElement {
    isContentEditable = false;
  }
  class FakeInput extends FakeElement {}
  class FakeTextArea extends FakeElement {}
  class FakeSelect extends FakeElement {}

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const stubDom = () => {
    vi.stubGlobal("HTMLElement", FakeElement);
    vi.stubGlobal("HTMLInputElement", FakeInput);
    vi.stubGlobal("HTMLTextAreaElement", FakeTextArea);
    vi.stubGlobal("HTMLSelectElement", FakeSelect);
  };

  it("is true for a textarea, an input, a select and contenteditable", () => {
    stubDom();
    const editable = new FakeElement();
    editable.isContentEditable = true;
    for (const target of [new FakeTextArea(), new FakeInput(), new FakeSelect(), editable]) {
      expect(isTypingTarget(target as unknown as EventTarget)).toBe(true);
    }
  });

  it("is false for other elements, null, and without a DOM", () => {
    expect(isTypingTarget(null)).toBe(false);
    stubDom();
    expect(isTypingTarget(new FakeElement() as unknown as EventTarget)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
