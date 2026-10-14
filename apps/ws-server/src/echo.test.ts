import { describe, expect, it } from "vitest";
import { echo } from "./echo.js";

describe("echo", () => {
  it("returns valid JSON unchanged", () => {
    const message = JSON.stringify({ type: "ping", payload: { n: 1 } });
    expect(echo(message)).toBe(message);
  });

  it("returns an error message for invalid JSON", () => {
    expect(JSON.parse(echo("not json"))).toEqual({
      type: "error",
      payload: { code: "VALIDATION_ERROR", message: "Message must be valid JSON" },
    });
  });
});
