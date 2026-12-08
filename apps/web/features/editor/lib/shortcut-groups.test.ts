import { describe, expect, it } from "vitest";
import {
  GESTURES,
  GROUP_ORDER,
  GROUP_OF_ACTION,
  shortcutGroups,
  shortcutId,
} from "./shortcut-groups";
import type { HelpGroup } from "./shortcut-groups";
import { SHORTCUTS, shortcutAllowed } from "./shortcuts";
import type { Shortcut, ShortcutAction } from "./shortcuts";

const allCombos = (groups: readonly HelpGroup[]) =>
  groups.flatMap((group) => group.rows.flatMap((row) => row.combos.map((combo) => combo.id)));
const shortcutCombos = (groups: readonly HelpGroup[]) =>
  allCombos(groups).filter((id) => !id.startsWith("gesture:"));
const labelsOf = (groups: readonly HelpGroup[], id: string) =>
  groups.find((group) => group.id === id)?.rows.map((row) => row.label) ?? [];

/** Shortcut entries that do not appear in any row (counted by key combination, not by label). */
function missingFromHelp(shortcuts: readonly Shortcut[]): string[] {
  const shown = new Set(shortcutCombos(shortcutGroups(true, shortcuts)));
  return shortcuts.map(shortcutId).filter((id) => !shown.has(id));
}

describe("every SHORTCUTS entry is in the help", () => {
  it("lands in exactly one row, counted by key combination", () => {
    const shown = shortcutCombos(shortcutGroups(true));
    expect([...shown].sort()).toEqual(SHORTCUTS.map(shortcutId).sort());
    expect(new Set(shown).size).toBe(shown.length);
  });

  it("has no entry that is missing from the dialog", () => {
    expect(missingFromHelp(SHORTCUTS)).toEqual([]);
  });

  it("fails for a new entry whose action is not assigned to a group", () => {
    // J: a key no real shortcut uses, so its id cannot collide with one.
    const forgotten: Shortcut = {
      key: "j",
      display: "J",
      label: "Forgotten",
      action: { type: "forgotten" } as unknown as ShortcutAction,
    };
    expect(missingFromHelp([...SHORTCUTS, forgotten])).toEqual(["j"]);
  });

  it("assigns every action type used in SHORTCUTS to one of the groups", () => {
    for (const shortcut of SHORTCUTS) {
      expect(GROUP_ORDER).toContain(GROUP_OF_ACTION[shortcut.action.type]);
    }
  });

  it("keeps merged rows: Delete and Backspace in one row, both redo keys in one row", () => {
    const rows = shortcutGroups(true).flatMap((group) => group.rows);
    const del = rows.find((row) => row.label === "Delete the selection");
    expect(del?.combos.map((combo) => combo.id)).toEqual(["delete", "backspace"]);
    const redo = rows.find((row) => row.label === "Redo");
    expect(redo?.combos.map((combo) => combo.id)).toEqual(["mod+shift+z", "mod+y"]);
  });
});

describe("shortcutGroups", () => {
  it("lists the groups in order: Tools, Edit, View, File", () => {
    expect(shortcutGroups(true).map((group) => group.title)).toEqual([
      "Tools",
      "Edit",
      "View",
      "File",
    ]);
  });

  it("splits the keys of a display string into key parts", () => {
    const rows = shortcutGroups(true).flatMap((group) => group.rows);
    const redo = rows.find((row) => row.label === "Redo");
    expect(redo?.combos[0]?.parts).toEqual([{ key: "Ctrl/Cmd" }, { key: "Shift" }, { key: "Z" }]);
  });

  it("puts the tools, undo, Space and save in their groups", () => {
    const groups = shortcutGroups(true);
    expect(labelsOf(groups, "tools")).toEqual(expect.arrayContaining(["Rectangle", "Eraser"]));
    expect(labelsOf(groups, "edit")).toEqual(expect.arrayContaining(["Undo", "Paste", "Group"]));
    expect(labelsOf(groups, "view")).toEqual(
      expect.arrayContaining(["Hold and drag to pan", "Keyboard shortcuts"]),
    );
    expect(labelsOf(groups, "file")).toEqual(
      expect.arrayContaining(["Save to file (JSON)", "Open file"]),
    );
  });

  it("gives a viewer only the shortcuts shortcutAllowed lets through", () => {
    const allowed = SHORTCUTS.filter((s) => shortcutAllowed(s.action, false)).map(shortcutId);
    expect(allowed.sort()).toEqual(
      ["v", "h", "k", "escape", "space", "mod+c", "mod+s", "?"].sort(),
    );
    expect(shortcutCombos(shortcutGroups(false)).sort()).toEqual(allowed.sort());
  });

  it("gives an editor every shortcut and a viewer no editing one", () => {
    const viewer = shortcutGroups(false);
    expect(labelsOf(viewer, "edit")).toEqual(["Copy"]);
    expect(labelsOf(viewer, "file")).toEqual(["Save to file (JSON)"]);
    expect(labelsOf(viewer, "tools")).toEqual(
      expect.not.arrayContaining(["Rectangle", "Keep the tool active (lock)"]),
    );
  });

  it("never returns an empty group", () => {
    for (const canEdit of [true, false]) {
      for (const group of shortcutGroups(canEdit)) expect(group.rows.length).toBeGreaterThan(0);
    }
  });
});

describe("pointer gestures", () => {
  const gestureIds = (canEdit: boolean) =>
    allCombos(shortcutGroups(canEdit)).filter((id) => id.startsWith("gesture:"));

  it("lists the gestures that are not in SHORTCUTS, each in a known group", () => {
    expect(GESTURES.length).toBeGreaterThan(0);
    for (const gesture of GESTURES) expect(GROUP_ORDER).toContain(gesture.group);
    expect(new Set(GESTURES.map((g) => g.id)).size).toBe(GESTURES.length);
    expect(gestureIds(true).sort()).toEqual(GESTURES.map((g) => g.id).sort());
  });

  it("shows an editor all of them", () => {
    const ids = gestureIds(true);
    for (const id of [
      "gesture:shift-click",
      "gesture:box-select",
      "gesture:pan-middle",
      "gesture:zoom-wheel",
      "gesture:pan-sideways",
      "gesture:shift-draw",
      "gesture:dblclick-text",
      "gesture:dblclick-lock",
      "gesture:alt-drag",
      "gesture:no-binding",
    ]) {
      expect(ids).toContain(id);
    }
  });

  it("shows a viewer pan, zoom and the select gestures, and nothing that edits", () => {
    expect(gestureIds(false).sort()).toEqual(
      [
        "gesture:shift-click",
        "gesture:box-select",
        "gesture:pan-middle",
        "gesture:zoom-wheel",
        "gesture:pan-sideways",
      ].sort(),
    );
  });

  it("describes the modifier gestures with the shared key names", () => {
    const keys = GESTURES.flatMap((g) =>
      g.parts.flatMap((part) => ("key" in part ? [part.key] : [])),
    );
    expect(new Set(keys)).toEqual(new Set(["Shift", "Ctrl/Cmd", "Alt"]));
  });
});
