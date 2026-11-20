/** What opened the shortcuts dialog, so closing it can put focus in the right place. */
export interface HelpOpener {
  /** Keyboard use (a click with detail 0, Enter in the menu, the ? key): focus comes back. */
  keyboard: boolean;
  /** The control to focus again after keyboard use. */
  element: HTMLElement | null;
}

// The data-ui-overlay attribute (UI_OVERLAY_ATTRIBUTE in hooks/use-draw-tool.ts); a literal
// here keeps this file free of hook imports.
const OVERLAY_SELECTOR = "[data-ui-overlay]";

/**
 * Focus after the dialog is gone: keyboard use returns it to the opener; mouse use leaves it
 * on the canvas (no overlay control keeps focus), so Space pans and never presses a button.
 */
export function restoreFocus(opener: HelpOpener): void {
  if (opener.keyboard) {
    if (opener.element?.isConnected) opener.element.focus();
    return;
  }
  const active = document.activeElement;
  if (
    active instanceof HTMLElement &&
    active !== document.body &&
    active.closest(OVERLAY_SELECTOR)
  ) {
    active.blur();
  }
}
