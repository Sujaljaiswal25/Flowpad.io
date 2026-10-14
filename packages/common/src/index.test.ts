import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "./index.js";

describe("@repo/common", () => {
  it("is importable", () => {
    expect(PACKAGE_NAME).toBe("@repo/common");
  });
});
