import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restoreFocus } from "./help-focus";

// No DOM in this test environment: minimal stand-ins for the parts restoreFocus touches.
class FakeElement {
  focused = false;
  blurred = false;
  constructor(
    public isConnected: boolean,
    private overlay: boolean,
  ) {}
  focus() {
    this.focused = true;
  }
  blur() {
    this.blurred = true;
  }
  closest(selector: string) {
    return selector === "[data-ui-overlay]" && this.overlay ? this : null;
  }
}

const body = new FakeElement(true, false);
let active: FakeElement = body;

beforeEach(() => {
  active = body;
  body.blurred = false;
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("document", {
    body,
    get activeElement() {
      return active;
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("restoreFocus", () => {
  it("keyboard use: focus goes back to the opener", () => {
    const opener = new FakeElement(true, true);
    restoreFocus({ keyboard: true, element: opener as unknown as HTMLElement });
    expect(opener.focused).toBe(true);
  });

  it("keyboard use: an opener that left the page is not focused", () => {
    const opener = new FakeElement(false, true);
    restoreFocus({ keyboard: true, element: opener as unknown as HTMLElement });
    expect(opener.focused).toBe(false);
  });

  it("mouse use: the opener is NOT focused, so Space cannot press it again", () => {
    const opener = new FakeElement(true, true);
    restoreFocus({ keyboard: false, element: opener as unknown as HTMLElement });
    expect(opener.focused).toBe(false);
  });

  it("mouse use: an overlay control that holds focus lets go of it (focus is on the canvas)", () => {
    const button = new FakeElement(true, true);
    active = button;
    restoreFocus({ keyboard: false, element: null });
    expect(button.blurred).toBe(true);
  });

  it("mouse use: nothing to release when focus is already on the page body", () => {
    restoreFocus({ keyboard: false, element: null });
    expect(body.blurred).toBe(false);
  });

  it("mouse use: a control outside the overlay UI keeps its focus", () => {
    const field = new FakeElement(true, false);
    active = field;
    restoreFocus({ keyboard: false, element: null });
    expect(field.blurred).toBe(false);
  });
});
