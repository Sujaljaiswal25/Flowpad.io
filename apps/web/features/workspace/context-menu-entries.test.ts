import { describe, expect, it, vi } from "vitest";
import type { MenuEntry } from "@/shared/ui/Menu";
import { CONTEXT_ACTIONS, contextMenuEntries } from "./context-menu-entries";
import type { ContextMenuInput } from "./context-menu-entries";

const shortcuts = Object.fromEntries(CONTEXT_ACTIONS.map((id) => [id, [`key-${id}`]])) as Record<
  (typeof CONTEXT_ACTIONS)[number],
  string[]
>;

const input = (overrides: Partial<ContextMenuInput> = {}): ContextMenuInput => {
  const actions = Object.fromEntries(
    [...CONTEXT_ACTIONS, "exportImage"].map((id) => [id, vi.fn()]),
  ) as unknown as ContextMenuInput["actions"];
  return {
    kind: "selection",
    canEdit: true,
    canGroup: true,
    canUngroup: true,
    busy: false,
    shortcuts,
    actions,
    ...overrides,
  };
};

const labels = (entries: readonly MenuEntry[]) =>
  entries.map((entry) => (entry.kind === "separator" ? "---" : entry.label));
const item = (entries: readonly MenuEntry[], label: string) => {
  const found = entries.find((e) => e.kind !== "separator" && e.label === label);
  if (found?.kind !== "item") throw new Error(`no item ${label}`);
  return found;
};

describe("contextMenuEntries: editor", () => {
  it("selection: the clipboard, duplicate and delete, group and ungroup, then the four layer orders", () => {
    expect(labels(contextMenuEntries(input()))).toEqual([
      "Copy",
      "Cut",
      "Paste",
      "---",
      "Duplicate",
      "Delete",
      "---",
      "Group",
      "Ungroup",
      "---",
      "Bring to front",
      "Bring forward",
      "Send backward",
      "Send to back",
    ]);
  });

  it("empty canvas: Paste and Export image only (no Select all: there is no such action)", () => {
    const entries = contextMenuEntries(input({ kind: "canvas" }));
    expect(labels(entries)).toEqual(["Paste", "---", "Export image..."]);
    expect(labels(entries)).not.toContain("Select all");
  });

  it("Paste is always enabled for an editor (the clipboard cannot be known)", () => {
    expect(item(contextMenuEntries(input({ kind: "canvas" })), "Paste").disabled).toBeFalsy();
    expect(item(contextMenuEntries(input()), "Paste").disabled).toBeFalsy();
  });

  it("Group and Ungroup follow canGroup and canUngroup", () => {
    const entries = contextMenuEntries(input({ canGroup: false, canUngroup: true }));
    expect(item(entries, "Group").disabled).toBe(true);
    expect(item(entries, "Ungroup").disabled).toBeFalsy();
    const other = contextMenuEntries(input({ canGroup: true, canUngroup: false }));
    expect(item(other, "Group").disabled).toBeFalsy();
    expect(item(other, "Ungroup").disabled).toBe(true);
  });

  it("while the store is busy everything that changes the scene is disabled; Copy stays", () => {
    const entries = contextMenuEntries(input({ busy: true }));
    for (const label of [
      "Cut",
      "Paste",
      "Duplicate",
      "Delete",
      "Group",
      "Ungroup",
      "Bring to front",
      "Bring forward",
      "Send backward",
      "Send to back",
    ]) {
      expect(item(entries, label).disabled).toBe(true);
    }
    expect(item(entries, "Copy").disabled).toBeFalsy();
  });

  it("Delete is styled as a danger item", () => {
    expect(item(contextMenuEntries(input()), "Delete").danger).toBe(true);
  });
});

describe("contextMenuEntries: viewer", () => {
  it("selection: Copy and Export only", () => {
    expect(labels(contextMenuEntries(input({ canEdit: false })))).toEqual([
      "Copy",
      "---",
      "Export image...",
    ]);
  });

  it("empty canvas: Export only (no Paste)", () => {
    expect(labels(contextMenuEntries(input({ canEdit: false, kind: "canvas" })))).toEqual([
      "Export image...",
    ]);
  });
});

describe("contextMenuEntries: shortcuts and actions", () => {
  it("shows the hints it is given (from SHORTCUTS), never typed here", () => {
    const entries = contextMenuEntries(input());
    expect(item(entries, "Copy").shortcut).toEqual(["key-copy"]);
    expect(item(entries, "Cut").shortcut).toEqual(["key-cut"]);
    expect(item(entries, "Paste").shortcut).toEqual(["key-paste"]);
    expect(item(entries, "Bring to front").shortcut).toEqual(["key-front"]);
    expect(item(entries, "Send to back").shortcut).toEqual(["key-back"]);
  });

  it("Export image has no shortcut (Ctrl/Cmd+Shift+E clashes with Firefox)", () => {
    expect(item(contextMenuEntries(input({ kind: "canvas" })), "Export image...").shortcut).toBe(
      undefined,
    );
  });

  it("each item calls its own action", () => {
    const i = input();
    const entries = contextMenuEntries(i);
    const calls: Record<string, string> = {
      Copy: "copy",
      Cut: "cut",
      Paste: "paste",
      Duplicate: "duplicate",
      Delete: "delete",
      Group: "group",
      Ungroup: "ungroup",
      "Bring to front": "front",
      "Bring forward": "forward",
      "Send backward": "backward",
      "Send to back": "back",
    };
    for (const [label, id] of Object.entries(calls)) {
      item(entries, label).onSelect();
      expect(i.actions[id as keyof typeof i.actions]).toHaveBeenCalledOnce();
    }
    const canvas = input({ kind: "canvas" });
    item(contextMenuEntries(canvas), "Export image...").onSelect();
    expect(canvas.actions.exportImage).toHaveBeenCalledOnce();
  });
});
