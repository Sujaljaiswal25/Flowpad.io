import { describe, expect, it } from "vitest";
import { assertTestDatabaseUrl } from "../../../fixtures/integration/test-database.js";

describe("assertTestDatabaseUrl", () => {
  it("accepts the test database", () => {
    expect(() =>
      assertTestDatabaseUrl("postgresql://postgres:postgres@localhost:5435/excalidraw_test"),
    ).not.toThrow();
  });

  it("refuses the dev database name", () => {
    expect(() =>
      assertTestDatabaseUrl("postgresql://postgres:postgres@localhost:5435/excalidraw"),
    ).toThrow(/test database/);
  });

  it("refuses the dev port even with a _test name", () => {
    expect(() =>
      assertTestDatabaseUrl("postgresql://postgres:postgres@localhost:5434/excalidraw_test"),
    ).toThrow(/test database/);
  });

  it("refuses something that is not a URL", () => {
    expect(() => assertTestDatabaseUrl("not a url")).toThrow();
  });
});
