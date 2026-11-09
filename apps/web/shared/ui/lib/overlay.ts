import type { MouseEvent } from "react";

/**
 * Controls floating over the canvas (keepCanvasFocus): data-ui-overlay keeps the press from
 * starting a draft, and preventing mousedown keeps focus where it was, so Space still pans
 * instead of pressing the button again. Keyboard focus is unaffected.
 */
export function overlayProps<E extends Element>(
  keepCanvasFocus: boolean | undefined,
  onMouseDown?: (event: MouseEvent<E>) => void,
): { "data-ui-overlay"?: ""; onMouseDown?: (event: MouseEvent<E>) => void } {
  if (!keepCanvasFocus) return onMouseDown ? { onMouseDown } : {};
  return {
    "data-ui-overlay": "",
    onMouseDown: (event) => {
      event.preventDefault();
      onMouseDown?.(event);
    },
  };
}

/** Joins class names, skipping empty ones. */
export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}
