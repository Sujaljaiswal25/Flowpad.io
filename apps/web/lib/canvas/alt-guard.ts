/**
 * On Windows and Linux, pressing and releasing Alt on its own focuses the browser menu
 * (Chrome/Edge menu button, Firefox menu bar). When Alt is used for a canvas gesture
 * (Alt-drag duplicate), the guard is armed and the Alt keydown and the next Alt keyup are
 * cancelled. It is never armed otherwise, so Alt keeps its normal meaning (menus, Alt+Tab,
 * AltGr) whenever the canvas is not using it.
 */
export class AltGuard {
  private armed = false;

  /**
   * Every pointer-down: Alt on the canvas arms it, anything without Alt clears it. It stays
   * armed after the drag ends, until the Alt keyup (drag, release mouse, then release Alt).
   */
  pointerDown(input: { altKey: boolean; onCanvas: boolean }): void {
    this.armed = input.altKey && input.onCanvas;
  }

  blur(): void {
    this.armed = false;
  }

  /**
   * Whether to preventDefault an Alt key event. `focusInField` is true while a text field or
   * UI overlay control has focus: then Alt is never touched. A keyup ends the gesture.
   */
  shouldPrevent(type: "keydown" | "keyup", focusInField: boolean): boolean {
    if (!this.armed || focusInField) return false;
    if (type === "keyup") this.armed = false;
    return true;
  }
}
