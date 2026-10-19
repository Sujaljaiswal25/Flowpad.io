import { describe, expect, it } from "vitest";
import { cursorLabel, MAX_CURSOR_LABEL } from "./cursor-label";

describe("cursorLabel", () => {
  it("keeps a short name as it is", () => {
    expect(cursorLabel("Asha Rao")).toBe("Asha Rao");
  });

  it("strips control characters and bidi overrides before drawing", () => {
    expect(cursorLabel("\u202eAsha\u0000\u2066 Rao\u2069")).toBe("Asha Rao");
    expect(cursorLabel("evil\u202Egnp.exe")).toBe("evilgnp.exe");
  });

  it('says "Unnamed" for a blank or fully stripped name', () => {
    expect(cursorLabel("")).toBe("Unnamed");
    expect(cursorLabel("  \u202e\u0007 ")).toBe("Unnamed");
  });

  it(`cuts long names to ${MAX_CURSOR_LABEL} characters plus an ellipsis, never inside an emoji`, () => {
    const long = "A".repeat(MAX_CURSOR_LABEL - 1) + "\ud83d\udc69\u200d\ud83d\udcbb" + "BBBB";
    expect(cursorLabel(long)).toBe(
      "A".repeat(MAX_CURSOR_LABEL - 1) + "\ud83d\udc69\u200d\ud83d\udcbb\u2026",
    );
    expect(cursorLabel("x".repeat(MAX_CURSOR_LABEL))).toBe("x".repeat(MAX_CURSOR_LABEL));
  });

  it("never splits a surrogate pair", () => {
    const name = "\ud835\udc9c".repeat(MAX_CURSOR_LABEL + 3);
    const label = cursorLabel(name);
    expect(label).toBe("\ud835\udc9c".repeat(MAX_CURSOR_LABEL) + "\u2026");
  });
});
