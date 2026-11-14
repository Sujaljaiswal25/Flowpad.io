import { describe, expect, it } from "vitest";
import { ariaKeyShortcuts } from "./aria-keys";

describe("ariaKeyShortcuts", () => {
  it("joins plain keys with +", () => {
    expect(ariaKeyShortcuts(["R"])).toBe("R");
    expect(ariaKeyShortcuts(["Shift", "Z"])).toBe("Shift+Z");
  });

  it("is undefined for no keys", () => {
    expect(ariaKeyShortcuts(undefined)).toBeUndefined();
    expect(ariaKeyShortcuts([])).toBeUndefined();
  });

  it("skips keys that are not valid aria-keyshortcuts values (Ctrl/Cmd until U6.5)", () => {
    expect(ariaKeyShortcuts(["Ctrl/Cmd", "Z"])).toBeUndefined();
    expect(ariaKeyShortcuts(["Ctrl/Cmd", "Shift", "Z"])).toBeUndefined();
  });
});
