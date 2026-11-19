/**
 * Choosing a menu entry: close the menu, then run the action synchronously in the same tick
 * (so a file input's click() or a clipboard write still counts as part of the user gesture).
 * Focus goes back to the trigger only when the menu had keyboard focus; after mouse use it
 * stays where it was (the canvas), so Space pans and Ctrl/Cmd+C/V keep working.
 */
export function runMenuSelection({
  focusInMenu,
  close,
  onSelect,
}: {
  focusInMenu: boolean;
  close(returnFocus: boolean): void;
  onSelect?: () => void;
}): void {
  close(focusInMenu);
  onSelect?.();
}
