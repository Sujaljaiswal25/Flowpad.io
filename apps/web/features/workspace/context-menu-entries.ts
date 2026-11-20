import type { MenuEntry } from "@/shared/ui/Menu";

// The canvas context menu (UI task U6.7): which entries it shows for a selection or the empty
// canvas, for an editor or a viewer. Pure, so the rules are unit tested. Every entry calls the
// action the shortcut or button already calls; the hints come from SHORTCUTS (the caller passes
// them), never typed here.

export type ContextMenuKind = "selection" | "canvas";

/** Actions that have a shortcut (hint). Export image has none. */
export const CONTEXT_ACTIONS = [
  "copy",
  "cut",
  "paste",
  "duplicate",
  "delete",
  "group",
  "ungroup",
  "front",
  "forward",
  "backward",
  "back",
] as const;
export type ContextAction = (typeof CONTEXT_ACTIONS)[number];

export interface ContextMenuInput {
  kind: ContextMenuKind;
  canEdit: boolean;
  /** The same rules as the style panel's Group and Ungroup buttons (selection-actions.ts). */
  canGroup: boolean;
  canUngroup: boolean;
  /** The store is busy (a gesture or an edit): nothing that changes the scene can act. */
  busy: boolean;
  shortcuts: Record<ContextAction, readonly string[]>;
  actions: Record<ContextAction | "exportImage", () => void>;
}

const SEPARATOR: MenuEntry = { kind: "separator" };

export function contextMenuEntries(input: ContextMenuInput): MenuEntry[] {
  const { kind, canEdit, canGroup, canUngroup, busy, shortcuts, actions } = input;

  const item = (
    id: ContextAction,
    label: string,
    options: { disabled?: boolean; danger?: boolean } = {},
  ): MenuEntry => ({
    kind: "item",
    label,
    shortcut: shortcuts[id],
    onSelect: actions[id],
    ...(options.disabled ? { disabled: true } : {}),
    ...(options.danger ? { danger: true } : {}),
  });
  /** Changes the scene: refused while the store is busy. */
  const edit = (id: ContextAction, label: string, disabled = false, danger = false) =>
    item(id, label, { disabled: busy || disabled, danger });

  const exportImage: MenuEntry = {
    kind: "item",
    label: "Export image...",
    onSelect: actions.exportImage,
  };

  if (!canEdit) {
    // Viewers: Copy (of a selection) and Export, nothing else.
    return kind === "selection" ? [item("copy", "Copy"), SEPARATOR, exportImage] : [exportImage];
  }
  if (kind === "canvas") return [edit("paste", "Paste"), SEPARATOR, exportImage];
  return [
    item("copy", "Copy"),
    edit("cut", "Cut"),
    edit("paste", "Paste"),
    SEPARATOR,
    edit("duplicate", "Duplicate"),
    edit("delete", "Delete", false, true),
    SEPARATOR,
    edit("group", "Group", !canGroup),
    edit("ungroup", "Ungroup", !canUngroup),
    SEPARATOR,
    edit("front", "Bring to front"),
    edit("forward", "Bring forward"),
    edit("backward", "Send backward"),
    edit("back", "Send to back"),
  ];
}
