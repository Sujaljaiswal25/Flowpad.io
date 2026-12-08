import { isViewerTool } from "../store/tools";
import type { Tool } from "../store/tools";

// Every keyboard shortcut of the canvas, in one place so a help dialog can list them.
// Single-key shortcuts never fire with Ctrl, Cmd or Alt held, so Ctrl/Cmd+A, D, V and friends
// keep their usual meaning. Only the entries marked `mod` need Ctrl or Cmd.
// Keys are matched by KeyboardEvent.key, case-insensitively, so they follow the keyboard
// layout. Nothing fires while typing in a text field (see isTypingTarget).

export interface KeyInput {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export type ShortcutAction =
  | { type: "tool"; tool: Tool }
  | { type: "toggleLock" }
  | { type: "escape" }
  | { type: "delete" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "duplicate" }
  | { type: "order"; placement: "front" | "back" | "forward" | "backward" }
  | { type: "group" }
  | { type: "ungroup" }
  /** Copy, cut, paste: listed for the help dialog, handled by the native clipboard events. */
  | { type: "clipboard"; op: "copy" | "cut" | "paste" }
  /** Save and open a JSON file: handled by MainMenu, which owns the file actions. */
  | { type: "saveFile" }
  | { type: "openFile" }
  | { type: "pan" }
  /** Opens the shortcuts dialog: handled by use-help-shortcut (the editor body owns it). */
  | { type: "help" };

export interface Shortcut {
  /** KeyboardEvent.key in lower case ("space" for the space bar). */
  key: string;
  /** What to show in the UI, e.g. "R". */
  display: string;
  label: string;
  action: ShortcutAction;
  /** Needs Ctrl (or Cmd on macOS). */
  mod?: boolean;
  /** With mod: needs Shift too. */
  shift?: boolean;
  /** KeyboardEvent.code that also matches (for keys whose character depends on the layout). */
  code?: string;
}

export const SHORTCUTS: readonly Shortcut[] = [
  { key: "v", display: "V", label: "Select", action: { type: "tool", tool: "selection" } },
  { key: "h", display: "H", label: "Hand (pan)", action: { type: "tool", tool: "hand" } },
  { key: "r", display: "R", label: "Rectangle", action: { type: "tool", tool: "rectangle" } },
  { key: "d", display: "D", label: "Diamond", action: { type: "tool", tool: "diamond" } },
  { key: "o", display: "O", label: "Ellipse", action: { type: "tool", tool: "ellipse" } },
  { key: "a", display: "A", label: "Arrow", action: { type: "tool", tool: "arrow" } },
  { key: "l", display: "L", label: "Line", action: { type: "tool", tool: "line" } },
  { key: "t", display: "T", label: "Text", action: { type: "tool", tool: "text" } },
  { key: "p", display: "P", label: "Draw (freehand)", action: { type: "tool", tool: "freedraw" } },
  { key: "e", display: "E", label: "Eraser", action: { type: "tool", tool: "eraser" } },
  { key: "k", display: "K", label: "Laser pointer", action: { type: "tool", tool: "laser" } },
  { key: "q", display: "Q", label: "Keep the tool active (lock)", action: { type: "toggleLock" } },
  {
    key: "escape",
    display: "Esc",
    label: "Cancel, clear the selection, back to select",
    action: { type: "escape" },
  },
  { key: "delete", display: "Delete", label: "Delete the selection", action: { type: "delete" } },
  {
    key: "backspace",
    display: "Backspace",
    label: "Delete the selection",
    action: { type: "delete" },
  },
  { key: "space", display: "Space", label: "Hold and drag to pan", action: { type: "pan" } },
  { key: "z", mod: true, display: "Ctrl/Cmd+Z", label: "Undo", action: { type: "undo" } },
  {
    key: "z",
    mod: true,
    shift: true,
    display: "Ctrl/Cmd+Shift+Z",
    label: "Redo",
    action: { type: "redo" },
  },
  { key: "y", mod: true, display: "Ctrl/Cmd+Y", label: "Redo", action: { type: "redo" } },
  {
    key: "c",
    mod: true,
    display: "Ctrl/Cmd+C",
    label: "Copy",
    action: { type: "clipboard", op: "copy" },
  },
  {
    key: "x",
    mod: true,
    display: "Ctrl/Cmd+X",
    label: "Cut",
    action: { type: "clipboard", op: "cut" },
  },
  {
    key: "v",
    mod: true,
    display: "Ctrl/Cmd+V",
    label: "Paste",
    action: { type: "clipboard", op: "paste" },
  },
  { key: "d", mod: true, display: "Ctrl/Cmd+D", label: "Duplicate", action: { type: "duplicate" } },
  {
    key: "]",
    code: "BracketRight",
    mod: true,
    display: "Ctrl/Cmd+]",
    label: "Bring forward",
    action: { type: "order", placement: "forward" },
  },
  {
    key: "[",
    code: "BracketLeft",
    mod: true,
    display: "Ctrl/Cmd+[",
    label: "Send backward",
    action: { type: "order", placement: "backward" },
  },
  {
    key: "]",
    code: "BracketRight",
    mod: true,
    shift: true,
    display: "Ctrl/Cmd+Shift+]",
    label: "Bring to front",
    action: { type: "order", placement: "front" },
  },
  {
    key: "[",
    code: "BracketLeft",
    mod: true,
    shift: true,
    display: "Ctrl/Cmd+Shift+[",
    label: "Send to back",
    action: { type: "order", placement: "back" },
  },
  { key: "g", mod: true, display: "Ctrl/Cmd+G", label: "Group", action: { type: "group" } },
  {
    key: "g",
    mod: true,
    shift: true,
    display: "Ctrl/Cmd+Shift+G",
    label: "Ungroup",
    action: { type: "ungroup" },
  },
  {
    key: "s",
    mod: true,
    display: "Ctrl/Cmd+S",
    label: "Save to file (JSON)",
    action: { type: "saveFile" },
  },
  { key: "o", mod: true, display: "Ctrl/Cmd+O", label: "Open file", action: { type: "openFile" } },
  // Matched by event.key "?" whatever Shift does: most layouts need Shift for it.
  { key: "?", display: "?", label: "Keyboard shortcuts", action: { type: "help" } },
];

/** Shift turns some keys into other characters on common layouts. */
const SHIFTED: Record<string, string> = { "}": "]", "{": "[" };

function hasModifier(event: KeyInput): boolean {
  return event.ctrlKey || event.metaKey || event.altKey;
}

export function shortcutAction(event: KeyInput): ShortcutAction | null {
  // Escape always cancels, whatever is held (e.g. Alt during an Alt-drag duplicate).
  if (event.key === "Escape") return { type: "escape" };
  if (event.altKey) return null;
  const mod = event.ctrlKey || event.metaKey;
  const raw = event.key === " " ? "space" : event.key.toLowerCase();
  const key = SHIFTED[raw] ?? raw;
  for (const shortcut of SHORTCUTS) {
    const keyMatches = shortcut.key === key || (!!shortcut.code && shortcut.code === event.code);
    if (!keyMatches || !!shortcut.mod !== mod) continue;
    if (shortcut.mod && !!shortcut.shift !== event.shiftKey) continue;
    return shortcut.action;
  }
  return null;
}

/** The shortcut letter shown on a toolbar button. */
export function toolShortcut(tool: Tool): Shortcut | undefined {
  return SHORTCUTS.find((s) => s.action.type === "tool" && s.action.tool === tool);
}

/**
 * The keys of the first shortcut for an action type, for a tooltip hint ("Ctrl/Cmd", "Z").
 * Taken from SHORTCUTS so they are never typed twice; empty when there is none.
 */
export function shortcutKeys(type: ShortcutAction["type"]): string[] {
  const shortcut = SHORTCUTS.find((s) => s.action.type === type);
  return shortcut ? shortcut.display.split("+") : [];
}

/**
 * The keys of the shortcut for exactly this action (layer order compares the placement and
 * the clipboard the operation too), for a button tooltip or a menu hint. Empty when the
 * action has no shortcut.
 */
export function shortcutKeysFor(action: ShortcutAction): string[] {
  const shortcut = SHORTCUTS.find(
    (s) =>
      s.action.type === action.type &&
      (s.action.type !== "order" ||
        (action.type === "order" && s.action.placement === action.placement)) &&
      (s.action.type !== "clipboard" || (action.type === "clipboard" && s.action.op === action.op)),
  );
  return shortcut ? shortcut.display.split("+") : [];
}

/** Space held down pans temporarily. Matched by code, so it works on any keyboard layout. */
export function isPanKey(event: KeyInput): boolean {
  return event.code === "Space" && !hasModifier(event);
}

/**
 * True while a modal dialog (import, export) is open: canvas shortcuts and clipboard events
 * are ignored, wherever focus is.
 */
export function isModalOpen(): boolean {
  if (typeof document === "undefined") return false;
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

/** True when the key press belongs to a text field, not the canvas. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/**
 * Whether a shortcut is available. A viewer (canEdit false) keeps only what changes nothing:
 * select, hand and laser, Escape, Space to pan, copy, save to file and the help dialog (PRD
 * COL-2, COL-11).
 */
export function shortcutAllowed(action: ShortcutAction, canEdit: boolean): boolean {
  if (canEdit) return true;
  switch (action.type) {
    case "tool":
      return isViewerTool(action.tool);
    case "clipboard":
      return action.op === "copy";
    case "escape":
    case "pan":
    case "saveFile":
    case "help":
      return true;
    default:
      return false;
  }
}
