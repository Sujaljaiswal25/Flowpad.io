import { describe, expect, it } from "vitest";
import { DEFAULT_NEXT_PATH, safeNextPath } from "./safe-next-path";

describe("safeNextPath", () => {
  it("keeps relative paths with query and hash", () => {
    expect(safeNextPath("/dashboard")).toBe("/dashboard");
    expect(safeNextPath("/canvas/abc?x=1&y=2#top")).toBe("/canvas/abc?x=1&y=2#top");
    expect(safeNextPath("/join/tok_123")).toBe("/join/tok_123");
  });

  it("falls back for missing or non-string values", () => {
    for (const raw of [undefined, null, "", 42, ["/canvas/a"]]) {
      expect(safeNextPath(raw)).toBe(DEFAULT_NEXT_PATH);
    }
    expect(DEFAULT_NEXT_PATH).toBe("/dashboard");
  });

  it("rejects protocol-relative and absolute URLs", () => {
    for (const raw of [
      "//evil.com",
      "///evil.com",
      "https://evil.com",
      "http:/evil.com",
      "javascript:alert(1)",
      "evil.com",
      "dashboard",
    ]) {
      expect(safeNextPath(raw)).toBe(DEFAULT_NEXT_PATH);
    }
  });

  it("rejects backslashes and control characters (browsers normalize them to //)", () => {
    for (const raw of [
      "/\\evil.com",
      "\\\\evil.com",
      "/a\\b",
      "/\t/evil.com",
      "/\n/evil.com",
      "/\u0000x",
    ]) {
      expect(safeNextPath(raw)).toBe(DEFAULT_NEXT_PATH);
    }
  });

  it("rejects percent-encoded slashes and backslashes that decode to an escape", () => {
    for (const raw of [
      "%2F%2Fevil.com",
      "/%2F%2Fevil.com",
      "/%2fevil.com",
      "%5C%5Cevil.com",
      "/%5Cevil.com",
      "/%5cevil.com",
      "/%09/evil.com",
      "/%E0%A4%A", // malformed encoding
    ]) {
      expect(safeNextPath(raw)).toBe(DEFAULT_NEXT_PATH);
    }
  });

  it("rejects very long values", () => {
    expect(safeNextPath(`/canvas/${"a".repeat(2048)}`)).toBe(DEFAULT_NEXT_PATH);
    expect(safeNextPath(`/canvas/${"a".repeat(100)}`)).toBe(`/canvas/${"a".repeat(100)}`);
  });

  it("does not send a signed-in user back to /signin or /signup", () => {
    for (const raw of ["/signin", "/signup", "/signin?next=/x", "/signup/", "/signin#a"]) {
      expect(safeNextPath(raw)).toBe(DEFAULT_NEXT_PATH);
    }
    expect(safeNextPath("/signing-tips")).toBe("/signing-tips");
  });
});

describe("safeNextPath for share links", () => {
  it("accepts a /join/<token> path (base64url tokens need no escaping)", () => {
    const path = `/join/${"Ab9_-".repeat(8)}xyz`;
    expect(safeNextPath(path)).toBe(path);
  });
});
