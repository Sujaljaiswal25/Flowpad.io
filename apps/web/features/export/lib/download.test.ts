import { describe, expect, it } from "vitest";
import { exportFileName } from "./download";

describe("exportFileName", () => {
  it("uses the local date and time, zero padded", () => {
    expect(exportFileName(new Date(2026, 0, 5, 9, 7), "json")).toBe(
      "excalclone-2026-01-05-0907.json",
    );
    expect(exportFileName(new Date(2026, 11, 31, 23, 59), "png")).toBe(
      "excalclone-2026-12-31-2359.png",
    );
  });
});
