import { describe, expect, it } from "vitest";
import { INITIAL_GUARD_STATE, onSessionRejected } from "./session-guard";

describe("onSessionRejected", () => {
  it("signs out and redirects the first time", () => {
    const first = onSessionRejected(INITIAL_GUARD_STATE);
    expect(first.signOut).toBe(true);
    expect(first.redirect).toBe(true);
    expect(first.state).toEqual({ signedOut: true, redirected: true });
  });

  it("does nothing more on later rejections in the same page load", () => {
    const { state } = onSessionRejected(INITIAL_GUARD_STATE);
    const again = onSessionRejected(state);
    expect(again.signOut).toBe(false);
    expect(again.redirect).toBe(false);
    expect(again.state).toEqual(state);
  });

  it("does not mutate the state it was given", () => {
    const before = { ...INITIAL_GUARD_STATE };
    onSessionRejected(INITIAL_GUARD_STATE);
    expect(INITIAL_GUARD_STATE).toEqual(before);
  });
});
