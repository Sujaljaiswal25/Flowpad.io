import type { ReactNode } from "react";
import type { MenuEntry } from "@/shared/ui/Menu";

// The editor's main menu (top left, UI task U6.4): which entries it shows, in which order.
// Pure, so the rules (viewer, guest, signed in, empty canvas) are unit tested.

export interface MainMenuActions {
  openFile(): void;
  insertImage(): void;
  saveFile(): void;
  exportImage(): void;
  copyPng(): void;
  /** Opens the keyboard shortcuts dialog. */
  showShortcuts(): void;
  /** Saves an open text edit (the menu keeps canvas focus, so the textarea never blurs). */
  saveOpenText(): void;
}

export type MainMenuIcon =
  "open" | "image" | "save" | "export" | "copy" | "shortcuts" | "signIn" | "signUp";

export interface MainMenuInput {
  canEdit: boolean;
  hasContent: boolean;
  /** The Theme row (menuitemradio items), shared with the user menu. */
  theme: MenuEntry;
  /** Signed-in account entries (Back to dashboard, Settings, Sign out); null for guests. */
  account: readonly MenuEntry[] | null;
  /** Display keys from SHORTCUTS (shortcutKeysFor), never typed in a component. */
  shortcuts: { save: readonly string[]; open: readonly string[]; help: readonly string[] };
  actions: MainMenuActions;
  icons?: Partial<Record<MainMenuIcon, ReactNode>>;
}

/** Runs saveOpenText before an account action (Sign out checks for unsaved changes after it). */
function afterSavingText(entry: MenuEntry, saveOpenText: () => void): MenuEntry {
  if (entry.kind !== "item") return entry;
  return {
    ...entry,
    onSelect: () => {
      saveOpenText();
      entry.onSelect();
    },
  };
}

export function mainMenuEntries({
  canEdit,
  hasContent,
  theme,
  account,
  shortcuts,
  actions,
  icons = {},
}: MainMenuInput): MenuEntry[] {
  const file: MenuEntry[] = [
    ...(canEdit
      ? ([
          {
            kind: "item",
            label: "Open file...",
            icon: icons.open,
            shortcut: shortcuts.open,
            onSelect: actions.openFile,
          },
          {
            kind: "item",
            label: "Insert image...",
            icon: icons.image,
            onSelect: actions.insertImage,
          },
        ] satisfies MenuEntry[])
      : []),
    {
      kind: "item",
      label: "Save to file (JSON)",
      icon: icons.save,
      shortcut: shortcuts.save,
      onSelect: actions.saveFile,
    },
    { kind: "item", label: "Export image...", icon: icons.export, onSelect: actions.exportImage },
    {
      kind: "item",
      label: "Copy as PNG",
      icon: icons.copy,
      disabled: !hasContent,
      onSelect: actions.copyPng,
    },
  ];
  const accountPart: MenuEntry[] = account
    ? account.map((entry) => afterSavingText(entry, actions.saveOpenText))
    : [
        { kind: "link", href: "/signin", label: "Sign in", icon: icons.signIn },
        { kind: "link", href: "/signup", label: "Sign up", icon: icons.signUp },
      ];
  const help: MenuEntry = {
    kind: "item",
    label: "Keyboard shortcuts",
    icon: icons.shortcuts,
    shortcut: shortcuts.help,
    onSelect: actions.showShortcuts,
  };
  return [...file, { kind: "separator" }, help, theme, { kind: "separator" }, ...accountPart];
}
