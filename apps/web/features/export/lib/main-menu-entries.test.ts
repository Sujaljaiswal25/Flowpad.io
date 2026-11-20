import { describe, expect, it } from "vitest";
import type { MenuEntry } from "@/shared/ui/Menu";
import { mainMenuEntries } from "./main-menu-entries";
import type { MainMenuInput } from "./main-menu-entries";

const theme: MenuEntry = {
  kind: "radios",
  label: "Theme",
  value: "system",
  options: [{ value: "system", label: "System" }],
  onChange: () => {},
};

const noop = () => {};
const input = (overrides: Partial<MainMenuInput> = {}): MainMenuInput => ({
  canEdit: true,
  hasContent: true,
  theme,
  account: null,
  shortcuts: { save: ["Ctrl/Cmd", "S"], open: ["Ctrl/Cmd", "O"], help: ["?"] },
  actions: {
    openFile: noop,
    insertImage: noop,
    saveFile: noop,
    exportImage: noop,
    copyPng: noop,
    saveOpenText: noop,
    showShortcuts: noop,
  },
  ...overrides,
});

const labels = (entries: readonly MenuEntry[]) =>
  entries.map((entry) => (entry.kind === "separator" ? "---" : entry.label));

const signedIn: MenuEntry[] = [
  { kind: "link", href: "/dashboard", label: "Back to dashboard" },
  { kind: "link", href: "/settings", label: "Settings" },
  { kind: "item", label: "Sign out", onSelect: noop },
];

describe("mainMenuEntries", () => {
  it("editor: file actions, Keyboard shortcuts, the theme row, then the account part", () => {
    expect(labels(mainMenuEntries(input({ account: signedIn })))).toEqual([
      "Open file...",
      "Insert image...",
      "Save to file (JSON)",
      "Export image...",
      "Copy as PNG",
      "---",
      "Keyboard shortcuts",
      "Theme",
      "---",
      "Back to dashboard",
      "Settings",
      "Sign out",
    ]);
  });

  it("viewer: no Open and no Insert, but Save, Export and Copy PNG stay", () => {
    const viewer = labels(mainMenuEntries(input({ canEdit: false, account: signedIn })));
    expect(viewer).not.toContain("Open file...");
    expect(viewer).not.toContain("Insert image...");
    for (const label of ["Save to file (JSON)", "Export image...", "Copy as PNG"]) {
      expect(viewer).toContain(label);
    }
  });

  it("Keyboard shortcuts is there for everyone: viewer, editor and guest", () => {
    for (const overrides of [{ canEdit: false }, { canEdit: true }, { account: signedIn }]) {
      expect(labels(mainMenuEntries(input(overrides)))).toContain("Keyboard shortcuts");
    }
  });

  it("Keyboard shortcuts shows the ? hint from the input and calls showShortcuts", () => {
    const calls: string[] = [];
    const entries = mainMenuEntries(
      input({
        shortcuts: { save: ["S"], open: ["O"], help: ["H"] },
        actions: { ...input().actions, showShortcuts: () => calls.push("help") },
      }),
    );
    const help = entries.find((e) => e.kind === "item" && e.label === "Keyboard shortcuts");
    expect(help).toMatchObject({ shortcut: ["H"] });
    if (help?.kind === "item") help.onSelect();
    expect(calls).toEqual(["help"]);
  });

  it("guest: Sign in and Sign up links, no dashboard, Settings or Sign out", () => {
    const entries = mainMenuEntries(input({ account: null }));
    const guest = labels(entries);
    expect(guest.slice(-2)).toEqual(["Sign in", "Sign up"]);
    for (const label of ["Back to dashboard", "Dashboard", "Settings", "Sign out"]) {
      expect(guest).not.toContain(label);
    }
    expect(
      entries.filter((e) => e.kind === "link").map((e) => e.kind === "link" && e.href),
    ).toEqual(["/signin", "/signup"]);
  });

  it("Copy as PNG is disabled on an empty canvas (Export stays: its dialog explains)", () => {
    const find = (entries: readonly MenuEntry[], label: string) =>
      entries.find((e) => e.kind !== "separator" && e.label === label);
    const empty = mainMenuEntries(input({ hasContent: false }));
    expect(find(empty, "Copy as PNG")).toMatchObject({ disabled: true });
    expect(find(mainMenuEntries(input()), "Copy as PNG")).toMatchObject({ disabled: false });
  });

  it("shortcut hints come from the input (SHORTCUTS), never typed here", () => {
    const entries = mainMenuEntries(
      input({ shortcuts: { save: ["X"], open: ["Y"], help: ["Z"] } }),
    );
    expect(entries.find((e) => e.kind === "item" && e.label.startsWith("Save"))).toMatchObject({
      shortcut: ["X"],
    });
    expect(entries.find((e) => e.kind === "item" && e.label.startsWith("Open"))).toMatchObject({
      shortcut: ["Y"],
    });
  });

  it("account actions save the open text first (Sign out before its unsaved check)", () => {
    const calls: string[] = [];
    const entries = mainMenuEntries(
      input({
        account: [{ kind: "item", label: "Sign out", onSelect: () => calls.push("signOut") }],
        actions: { ...input().actions, saveOpenText: () => calls.push("saveText") },
      }),
    );
    const signOut = entries.find((e) => e.kind === "item" && e.label === "Sign out");
    if (signOut?.kind === "item") signOut.onSelect();
    expect(calls).toEqual(["saveText", "signOut"]);
  });
});
