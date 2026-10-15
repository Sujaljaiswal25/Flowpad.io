import type { Tool } from "../store/tools";

// Every keyboard shortcut of the canvas, in one place so a help dialog can list them.
// Single-key shortcuts never fire with Ctrl, Cmd or Alt held, so Ctrl/Cmd+A, D, V and friends
// keep their usual meaning. Only the entries marked `mod` (undo, redo) need Ctrl or Cmd.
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
  | { type: "pan" };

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
}

export const SHORTCUTS: readonly Shortcut[] = [
  { key: "v", display: "V", label: "Select", action: { type: "tool", tool: "selection" } },
  { key: "h", display: "H", label: "Hand (pan)", action: { type: "tool", tool: "hand" } },
  { key: "r", display: "R", label: "Rectangle", action: { type: "tool", tool: "rectangle" } },
  { key: "d", display: "D", label: "Diamond", action: { type: "tool", tool: "diamond" } },
  { key: "o", display: "O", label: "Ellipse", action: { type: "tool", tool: "ellipse" } },
  { key: "a", display: "A", label: "Arrow", action: { type: "tool", tool: "arrow" } },
  { key: "l", display: "L", label: "Line", action: { type: "tool", tool: "line" } },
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
];

function hasModifier(event: KeyInput): boolean {
  return event.ctrlKey || event.metaKey || event.altKey;
}

export function shortcutAction(event: KeyInput): ShortcutAction | null {
  if (event.altKey) return null;
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key === " " ? "space" : event.key.toLowerCase();
  for (const shortcut of SHORTCUTS) {
    if (shortcut.key !== key || !!shortcut.mod !== mod) continue;
    if (shortcut.mod && !!shortcut.shift !== event.shiftKey) continue;
    return shortcut.action;
  }
  return null;
}

/** The shortcut letter shown on a toolbar button. */
export function toolShortcut(tool: Tool): Shortcut | undefined {
  return SHORTCUTS.find((s) => s.action.type === "tool" && s.action.tool === tool);
}

/** Space held down pans temporarily. Matched by code, so it works on any keyboard layout. */
export function isPanKey(event: KeyInput): boolean {
  return event.code === "Space" && !hasModifier(event);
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
