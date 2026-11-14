import { describe, expect, it } from "vitest";
import { MIXED } from "./style";
import { isColorChecked, parseCustomColor } from "./custom-color";

describe("parseCustomColor", () => {
  it("accepts #rgb and #rrggbb, trimmed and lowercased", () => {
    expect(parseCustomColor("#1971C2", "strokeColor")).toBe("#1971c2");
    expect(parseCustomColor("  #abc ", "fillColor")).toBe("#aabbcc");
    expect(parseCustomColor("#ABC", "strokeColor")).toBe("#aabbcc");
  });

  it("refuses anything that is not a 3 or 6 digit hex colour", () => {
    for (const input of [
      "",
      "   ",
      "#",
      "1971c2",
      "#12",
      "#1234",
      "#12345",
      "#1234567",
      "#12345678",
      "#ggg",
      "#12 345",
      "red",
      "transparent",
      "rgb(0, 0, 0)",
      "javascript:alert(1)",
    ]) {
      expect(parseCustomColor(input, "strokeColor"), input).toBeNull();
      expect(parseCustomColor(input, "fillColor"), input).toBeNull();
    }
  });
});

describe("isColorChecked", () => {
  it("compares trimmed, case-insensitive, with #abc equal to #aabbcc", () => {
    expect(isColorChecked("#1971c2", "#1971c2")).toBe(true);
    expect(isColorChecked(" #1971C2 ", "#1971c2")).toBe(true);
    expect(isColorChecked("#abc", "#aabbcc")).toBe(true);
    expect(isColorChecked("#AABBCC", "#abc")).toBe(true);
    expect(isColorChecked("#1971c2", "#1971c3")).toBe(false);
    expect(isColorChecked("#abc", "#abd")).toBe(false);
  });

  it("treats transparent as equal only to transparent", () => {
    expect(isColorChecked("transparent", "transparent")).toBe(true);
    expect(isColorChecked(" Transparent ", "transparent")).toBe(true);
    expect(isColorChecked("transparent", "#ffffff")).toBe(false);
    expect(isColorChecked("#ffffff", "transparent")).toBe(false);
    expect(isColorChecked("#0000", "transparent")).toBe(false);
  });

  it("checks nothing for Mixed or a missing value", () => {
    expect(isColorChecked(MIXED, "#1e1e1e")).toBe(false);
    expect(isColorChecked(MIXED, "transparent")).toBe(false);
    expect(isColorChecked(undefined, "#1e1e1e")).toBe(false);
  });

  it("compares other stored formats as trimmed, lowercased text", () => {
    expect(isColorChecked("RGB(1, 2, 3)", "rgb(1, 2, 3)")).toBe(true);
    expect(isColorChecked("rgb(1, 2, 3)", "#010203")).toBe(false);
  });
});
