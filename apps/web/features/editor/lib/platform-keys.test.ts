import { describe, expect, it } from "vitest";
import { isMacPlatform, platformKeys } from "./platform-keys";

describe("isMacPlatform", () => {
  it.each(["macOS", "MacIntel", "MacPPC", "iPhone", "iPad"])("%s is a Mac platform", (platform) => {
    expect(isMacPlatform(platform)).toBe(true);
  });

  it.each(["Windows", "Win32", "Linux x86_64", "Android", "", "CrOS"])(
    "%j is not a Mac platform",
    (platform) => {
      expect(isMacPlatform(platform)).toBe(false);
    },
  );
});

describe("platformKeys", () => {
  it("shows Cmd, Option and Shift symbols on a Mac", () => {
    expect(platformKeys(["Ctrl/Cmd", "Shift", "Z"], true)).toEqual(["⌘", "⇧", "Z"]);
    expect(platformKeys(["Alt"], true)).toEqual(["⌥"]);
  });

  it("shows Ctrl, Alt and Shift as words everywhere else", () => {
    expect(platformKeys(["Ctrl/Cmd", "Shift", "Z"], false)).toEqual(["Ctrl", "Shift", "Z"]);
    expect(platformKeys(["Alt"], false)).toEqual(["Alt"]);
  });

  it("leaves every other key as it is", () => {
    for (const mac of [true, false]) {
      expect(platformKeys(["Esc", "Delete", "Backspace", "Space", "?", "]", "["], mac)).toEqual([
        "Esc",
        "Delete",
        "Backspace",
        "Space",
        "?",
        "]",
        "[",
      ]);
    }
  });

  it("does not change the input", () => {
    const keys = ["Ctrl/Cmd", "S"];
    platformKeys(keys, true);
    expect(keys).toEqual(["Ctrl/Cmd", "S"]);
  });
});
