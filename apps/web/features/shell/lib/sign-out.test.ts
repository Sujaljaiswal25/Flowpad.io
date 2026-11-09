import { describe, expect, it } from "vitest";
import { NETWORK_ERROR_MESSAGE } from "@/shared/api/api";
import { SIGN_OUT_FAILED_MESSAGE, signOutMessage, signOutNeedsConfirm } from "./sign-out";

describe("signOutNeedsConfirm", () => {
  it("asks only while saving or offline with unconfirmed changes (as beforeunload)", () => {
    expect(signOutNeedsConfirm("saving", true)).toBe(true);
    expect(signOutNeedsConfirm("offline", true)).toBe(true);
  });

  it("never asks without unconfirmed changes or in any other status", () => {
    expect(signOutNeedsConfirm("saving", false)).toBe(false);
    expect(signOutNeedsConfirm("offline", false)).toBe(false);
    expect(signOutNeedsConfirm("saved", true)).toBe(false);
    expect(signOutNeedsConfirm("connecting", true)).toBe(false);
  });
});

describe("signOutMessage", () => {
  it("has a toast text for the failures that stay signed in, none otherwise", () => {
    expect(signOutMessage("network")).toBe(NETWORK_ERROR_MESSAGE);
    expect(signOutMessage("failed")).toBe(SIGN_OUT_FAILED_MESSAGE);
    expect(signOutMessage("ok")).toBeNull();
    expect(signOutMessage("rejected")).toBeNull();
  });
});
