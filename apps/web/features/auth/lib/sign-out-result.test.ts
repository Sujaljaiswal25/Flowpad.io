import { describe, expect, it } from "vitest";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/shared/api/api";
import { signOutResult } from "./sign-out-result";

describe("signOutResult", () => {
  it("maps a network failure, a 401 and anything else", () => {
    expect(signOutResult(new ApiError("NETWORK_ERROR", 0, NETWORK_ERROR_MESSAGE))).toBe("network");
    expect(signOutResult(new ApiError("UNAUTHENTICATED", 401, "x"))).toBe("rejected");
    expect(signOutResult(new ApiError("RATE_LIMITED", 429, "x"))).toBe("failed");
    expect(signOutResult(new Error("boom"))).toBe("failed");
  });
});
