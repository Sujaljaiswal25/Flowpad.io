import { describe, expect, it } from "vitest";
import { z } from "zod";
import { envFields, parseEnv } from "./env.js";

const schema = z.object({
  PORT: envFields.port(4000),
  DATABASE_URL: envFields.postgresUrl(),
  JWT_SECRET: envFields.secret(),
  WEB_ORIGIN: envFields.httpUrl(),
  GEMINI_API_KEY: envFields.nonEmpty(),
  AI_DAILY_LIMIT: envFields.positiveInt(),
  NODE_ENV: envFields.nodeEnv(),
});

const valid = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5434/excalidraw",
  JWT_SECRET: "x".repeat(32),
  WEB_ORIGIN: "http://localhost:3000",
  GEMINI_API_KEY: "key",
  AI_DAILY_LIMIT: "15",
};

function errorMessage(source: Record<string, string | undefined>): string {
  const result = parseEnv(schema, source);
  if (result.success) throw new Error("expected parseEnv to fail");
  return result.message;
}

describe("parseEnv", () => {
  it("parses valid values and applies defaults", () => {
    expect(parseEnv(schema, valid)).toEqual({
      success: true,
      data: { ...valid, PORT: 4000, AI_DAILY_LIMIT: 15, NODE_ENV: "development" },
    });
  });

  it("coerces numbers from strings", () => {
    const result = parseEnv(schema, { ...valid, PORT: "5000" });
    expect(result.success && result.data.PORT).toBe(5000);
  });

  it("ignores variables that are not in the schema", () => {
    const result = parseEnv(schema, { ...valid, PATH: "/usr/bin" });
    expect(result.success && "PATH" in result.data).toBe(false);
  });

  it("reports a missing variable as required", () => {
    const source: Record<string, string> = { ...valid };
    delete source.JWT_SECRET;
    expect(errorMessage(source)).toContain("  - JWT_SECRET: required");
  });

  it("treats an empty value as missing", () => {
    expect(errorMessage({ ...valid, GEMINI_API_KEY: "" })).toContain("GEMINI_API_KEY: required");
  });

  it("uses the default when an optional value is empty", () => {
    const result = parseEnv(schema, { ...valid, PORT: "" });
    expect(result.success && result.data.PORT).toBe(4000);
  });

  it("lists every problem at once, with a hint", () => {
    const message = errorMessage({ ...valid, JWT_SECRET: "short", PORT: "70000" });
    expect(message.split("\n")).toEqual([
      "Invalid environment variables:",
      "  - PORT: must be a port number (1-65535)",
      "  - JWT_SECRET: must be at least 32 characters",
      "See .env.example at the repo root.",
    ]);
  });

  it("does not print the invalid values", () => {
    expect(errorMessage({ ...valid, JWT_SECRET: "my-short-secret" })).not.toContain(
      "my-short-secret",
    );
  });
});

describe("envFields", () => {
  const field = (schemaField: z.ZodType, value: string | undefined) =>
    parseEnv(z.object({ V: schemaField }), { V: value }).success;

  it("port accepts 1-65535 only", () => {
    expect(field(envFields.port(), "1")).toBe(true);
    expect(field(envFields.port(), "65535")).toBe(true);
    expect(field(envFields.port(), "0")).toBe(false);
    expect(field(envFields.port(), "65536")).toBe(false);
    expect(field(envFields.port(), "80.5")).toBe(false);
    expect(field(envFields.port(), "abc")).toBe(false);
  });

  it("port without a default is required", () => {
    expect(field(envFields.port(), undefined)).toBe(false);
  });

  it("postgresUrl accepts postgres and postgresql URLs only", () => {
    expect(field(envFields.postgresUrl(), "postgres://u:p@localhost:5432/db")).toBe(true);
    expect(field(envFields.postgresUrl(), "postgresql://u:p@localhost:5432/db")).toBe(true);
    expect(field(envFields.postgresUrl(), "mysql://u:p@localhost:3306/db")).toBe(false);
    expect(field(envFields.postgresUrl(), "not a url")).toBe(false);
  });

  it("httpUrl accepts http and https URLs only", () => {
    expect(field(envFields.httpUrl(), "http://localhost:3000")).toBe(true);
    expect(field(envFields.httpUrl(), "https://example.com")).toBe(true);
    expect(field(envFields.httpUrl(), "ws://localhost:8080")).toBe(false);
    expect(field(envFields.httpUrl(), "localhost:3000")).toBe(false);
  });

  it("secret needs at least 32 characters", () => {
    expect(field(envFields.secret(), "x".repeat(32))).toBe(true);
    expect(field(envFields.secret(), "x".repeat(31))).toBe(false);
  });

  it("positiveInt rejects zero, negatives and fractions", () => {
    expect(field(envFields.positiveInt(), "1")).toBe(true);
    expect(field(envFields.positiveInt(), "0")).toBe(false);
    expect(field(envFields.positiveInt(), "-3")).toBe(false);
    expect(field(envFields.positiveInt(), "1.5")).toBe(false);
  });

  it("nodeEnv accepts development, test and production, defaulting to development", () => {
    expect(field(envFields.nodeEnv(), "production")).toBe(true);
    expect(field(envFields.nodeEnv(), "staging")).toBe(false);
    const result = parseEnv(z.object({ V: envFields.nodeEnv() }), {});
    expect(result.success && result.data.V).toBe("development");
  });
});
