import { SHORTCUTS, shortcutAllowed } from "./shortcuts";
import type { Shortcut, ShortcutAction } from "./shortcuts";

// What the keyboard shortcuts dialog lists. Rows come from SHORTCUTS (never retyped here);
// the only choices made in this file are which group an action belongs to and the pointer
// gestures, which have no entry in SHORTCUTS. Pure, so the rules are unit tested.

export type GroupId = "tools" | "edit" | "view" | "file";

export const GROUP_ORDER: readonly GroupId[] = ["tools", "edit", "view", "file"];

const GROUP_TITLES: Record<GroupId, string> = {
  tools: "Tools",
  edit: "Edit",
  view: "View",
  file: "File",
};

/**
 * The group of every action type. A Record over all action types, so adding an action to
 * SHORTCUTS without choosing its group does not typecheck (and the test fails at runtime).
 */
export const GROUP_OF_ACTION: Record<ShortcutAction["type"], GroupId> = {
  tool: "tools",
  toggleLock: "tools",
  escape: "tools",
  delete: "edit",
  undo: "edit",
  redo: "edit",
  duplicate: "edit",
  order: "edit",
  group: "edit",
  ungroup: "edit",
  clipboard: "edit",
  saveFile: "file",
  openFile: "file",
  pan: "view",
  help: "view",
};

/** A key (shown in a Kbd, mapped for the platform) or plain text. */
export type HelpPart = { key: string } | { text: string };

/** One way to do a row's action. `id` identifies the SHORTCUTS entry (or the gesture). */
export interface HelpCombo {
  id: string;
  parts: readonly HelpPart[];
}

export interface HelpRow {
  id: string;
  label: string;
  combos: readonly HelpCombo[];
}

export interface HelpGroup {
  id: GroupId;
  title: string;
  rows: readonly HelpRow[];
}

/** A pointer or wheel gesture: not in SHORTCUTS, shown as a plain row. */
export interface Gesture {
  id: string;
  group: GroupId;
  label: string;
  parts: readonly HelpPart[];
  /** Changes the canvas, so a viewer does not see it. */
  editOnly: boolean;
}

const shift = { key: "Shift" } as const;
const mod = { key: "Ctrl/Cmd" } as const;

export const GESTURES: readonly Gesture[] = [
  {
    id: "gesture:shift-click",
    group: "tools",
    label: "Add to the selection",
    parts: [shift, { text: "+ click" }],
    editOnly: false,
  },
  {
    id: "gesture:box-select",
    group: "tools",
    label: "Select several elements",
    parts: [{ text: "Drag on empty space" }],
    editOnly: false,
  },
  {
    id: "gesture:shift-draw",
    group: "tools",
    label: "Keep square, or snap lines to 15°",
    parts: [shift, { text: "while drawing" }],
    editOnly: true,
  },
  {
    id: "gesture:dblclick-text",
    group: "tools",
    label: "Edit text",
    parts: [{ text: "Double-click a shape or text" }],
    editOnly: true,
  },
  {
    id: "gesture:dblclick-lock",
    group: "tools",
    label: "Keep a tool active",
    parts: [{ text: "Double-click its toolbar button" }],
    editOnly: true,
  },
  {
    id: "gesture:alt-drag",
    group: "edit",
    label: "Duplicate while dragging",
    parts: [{ key: "Alt" }, { text: "+ drag" }],
    editOnly: true,
  },
  {
    id: "gesture:no-binding",
    group: "edit",
    label: "Turn off arrow binding",
    parts: [mod, { text: "while dragging an arrow end" }],
    editOnly: true,
  },
  {
    id: "gesture:pan-middle",
    group: "view",
    label: "Pan",
    parts: [{ text: "Middle mouse button + drag" }],
    editOnly: false,
  },
  {
    id: "gesture:zoom-wheel",
    group: "view",
    label: "Zoom",
    parts: [mod, { text: "+ mouse wheel" }],
    editOnly: false,
  },
  {
    id: "gesture:pan-sideways",
    group: "view",
    label: "Pan sideways",
    parts: [shift, { text: "+ mouse wheel" }],
    editOnly: false,
  },
];

/** Identifies a SHORTCUTS entry by its key combination (labels repeat: Redo, Delete). */
export function shortcutId(shortcut: Shortcut): string {
  return `${shortcut.mod ? "mod+" : ""}${shortcut.shift ? "shift+" : ""}${shortcut.key}`;
}

/**
 * The dialog's content for an editor (`canEdit`) or a viewer: every SHORTCUTS entry that
 * shortcutAllowed lets through, rows with the same label merged (Delete and Backspace, both
 * redo keys), then the gestures; groups in GROUP_ORDER, empty ones left out.
 */
export function shortcutGroups(
  canEdit: boolean,
  shortcuts: readonly Shortcut[] = SHORTCUTS,
): HelpGroup[] {
  const rows = new Map<GroupId, Map<string, HelpRow>>();
  const add = (group: GroupId, label: string, combo: HelpCombo) => {
    const inGroup = rows.get(group) ?? new Map<string, HelpRow>();
    const row = inGroup.get(label);
    inGroup.set(
      label,
      row
        ? { ...row, combos: [...row.combos, combo] }
        : { id: `${group}:${label}`, label, combos: [combo] },
    );
    rows.set(group, inGroup);
  };

  for (const shortcut of shortcuts) {
    const group = GROUP_OF_ACTION[shortcut.action.type];
    // An action nobody assigned to a group has no home: it stays out (and the test fails).
    if (!group || !shortcutAllowed(shortcut.action, canEdit)) continue;
    const parts = shortcut.display.split("+").map((key) => ({ key }));
    add(group, shortcut.label, { id: shortcutId(shortcut), parts });
  }
  for (const gesture of GESTURES) {
    if (gesture.editOnly && !canEdit) continue;
    add(gesture.group, gesture.label, { id: gesture.id, parts: gesture.parts });
  }

  return GROUP_ORDER.flatMap((id) => {
    const inGroup = rows.get(id);
    return inGroup ? [{ id, title: GROUP_TITLES[id], rows: [...inGroup.values()] }] : [];
  });
}
