import type { Tool } from "../store/tools";

// Keyboard shortcuts for the canvas. Tool shortcuts never fire with Ctrl, Cmd or Alt held,
// so Ctrl/Cmd+V (paste) and friends keep working.

export interface KeyInput {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

const TOOL_KEYS: Record<string, Tool> = {
  h: "hand",
  v: "selection",
};

function hasModifier(event: KeyInput): boolean {
  return event.ctrlKey || event.metaKey || event.altKey;
}

export function shortcutTool(event: KeyInput): Tool | null {
  if (hasModifier(event)) return null;
  return TOOL_KEYS[event.key.toLowerCase()] ?? null;
}

/** Space held down pans temporarily. */
export function isPanKey(event: KeyInput): boolean {
  return event.code === "Space" && !hasModifier(event);
}

/** True when the key press belongs to a text field, not the canvas. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}
