import { describe, expect, it, vi } from "vitest";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/shared/api/api";
import {
  COPY_FAILED_MESSAGE,
  copyText,
  describeExpiry,
  expiresAtFor,
  joinFailure,
  SHARE_EXPIRY_CHOICES,
  shareLinksErrorMessage,
  NOT_OWNER_MESSAGE,
} from "./share-links";

const NOW = new Date("2026-10-20T12:00:00.000Z");
const utc = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

describe("expiry choices", () => {
  it("offers never, 1 day, 7 days and 30 days", () => {
    expect(SHARE_EXPIRY_CHOICES.map((choice) => choice.label)).toEqual([
      "Never",
      "1 day",
      "7 days",
      "30 days",
    ]);
  });

  it("turns a choice into an ISO expiry from now (null for never)", () => {
    expect(expiresAtFor("never", NOW)).toBeNull();
    expect(expiresAtFor("1d", NOW)).toBe("2026-10-21T12:00:00.000Z");
    expect(expiresAtFor("7d", NOW)).toBe("2026-10-27T12:00:00.000Z");
    expect(expiresAtFor("30d", NOW)).toBe("2026-11-19T12:00:00.000Z");
  });

  it("describes the expiry with the date, or never, or expired", () => {
    expect(describeExpiry(null, NOW, utc)).toBe("Never expires");
    expect(describeExpiry("2026-10-27T12:00:00.000Z", NOW, utc)).toBe(
      "Expires Oct 27, 2026, 12:00 PM",
    );
    expect(describeExpiry(NOW.toISOString(), NOW, utc)).toBe("Expired on Oct 20, 2026, 12:00 PM");
  });
});

describe("shareLinksErrorMessage", () => {
  it("explains that only the owner manages links for 403 and 404", () => {
    for (const status of [403, 404]) {
      const code = status === 403 ? "FORBIDDEN" : "NOT_FOUND";
      expect(shareLinksErrorMessage(new ApiError(code, status, "x"))).toBe(NOT_OWNER_MESSAGE);
    }
  });

  it("passes other API messages through, and anything else is the network message", () => {
    expect(shareLinksErrorMessage(new ApiError("RATE_LIMITED", 429, "Too many."))).toBe(
      "Too many.",
    );
    expect(shareLinksErrorMessage(new Error("boom"))).toBe(NETWORK_ERROR_MESSAGE);
  });
});

describe("joinFailure", () => {
  it("maps INVALID_LINK to the friendly invalid page", () => {
    expect(joinFailure(new ApiError("INVALID_LINK", 410, "x"))).toEqual({ kind: "invalid" });
  });

  it("maps 401 to a new sign-in", () => {
    expect(joinFailure(new ApiError("UNAUTHENTICATED", 401, "x"))).toEqual({
      kind: "unauthenticated",
    });
  });

  it("lets everything else retry with a message", () => {
    expect(joinFailure(new ApiError("RATE_LIMITED", 429, "Too many."))).toEqual({
      kind: "retry",
      message: "Too many.",
    });
    expect(joinFailure(new TypeError("x"))).toEqual({
      kind: "retry",
      message: NETWORK_ERROR_MESSAGE,
    });
  });
});

describe("copyText", () => {
  it("writes to the clipboard", async () => {
    const writeText = vi.fn(async () => undefined);
    await expect(copyText("hello", { writeText })).resolves.toBe("copied");
    expect(writeText).toHaveBeenCalledWith("hello");
  });

  it("reports a failure when the clipboard rejects or is missing", async () => {
    const writeText = vi.fn(async () => {
      throw new DOMException("denied", "NotAllowedError");
    });
    await expect(copyText("hello", { writeText })).resolves.toBe("failed");
    await expect(copyText("hello", undefined)).resolves.toBe("failed");
    expect(COPY_FAILED_MESSAGE).toMatch(/copy it/i);
  });
});
