import type { Member } from "@repo/common";
import { describe, expect, it } from "vitest";
import { ApiError } from "@/shared/api/api";
import {
  createLeaveGuard,
  fatalOutcome,
  memberName,
  membersErrorMessage,
  optimistic,
  removeConfirmText,
  sortMembers,
  withoutMember,
  withRole,
} from "./members";

const owner: Member = { userId: "o", name: "Olive", avatar: null, role: "OWNER" };
const eddie: Member = { userId: "e", name: "eddie", avatar: null, role: "EDITOR" };
const ana: Member = { userId: "a", name: "Ana", avatar: null, role: "VIEWER" };
const me: Member = { userId: "m", name: "Zed", avatar: null, role: "VIEWER" };

describe("sortMembers", () => {
  it("owner first, then you, then by name (case-insensitive)", () => {
    expect(sortMembers([eddie, me, ana, owner], "m").map((m) => m.userId)).toEqual([
      "o",
      "m",
      "a",
      "e",
    ]);
  });
});

describe("optimistic updates", () => {
  it("withRole changes only that member; withoutMember drops only them", () => {
    const list = [owner, eddie, ana];
    expect(withRole(list, "e", "VIEWER").map((m) => m.role)).toEqual(["OWNER", "VIEWER", "VIEWER"]);
    expect(list[1]?.role).toBe("EDITOR"); // Not mutated: the rollback copy stays valid.
    expect(withoutMember(list, "a").map((m) => m.userId)).toEqual(["o", "e"]);
  });
});

describe("memberName", () => {
  it("strips control and bidi characters; falls back for an empty name", () => {
    expect(memberName("Ada‮\u0007 Lovelace")).toBe("Ada Lovelace");
    expect(memberName("‏\u0000")).toBe("Unnamed member");
  });

  it("the remove confirmation names the person", () => {
    expect(removeConfirmText("Ada‮")).toBe(
      "Remove Ada from this canvas? They lose access at once.",
    );
  });
});

describe("membersErrorMessage", () => {
  it("maps the server's answers to short texts", () => {
    expect(membersErrorMessage(new ApiError("FORBIDDEN", 403, "x"))).toMatch(/only the owner/i);
    expect(membersErrorMessage(new ApiError("NOT_FOUND", 404, "x"))).toMatch(/no longer/i);
    expect(membersErrorMessage(new Error("boom"))).toMatch(/try again/i);
  });
});

describe("createLeaveGuard (no 4403 panel after Leave canvas)", () => {
  it("holds back 'forbidden' while leaving and drops it once the leave succeeded", () => {
    const guard = createLeaveGuard();
    guard.start();
    expect(guard.filter("forbidden")).toBeNull();
    expect(guard.succeeded()).toBe(true);
    expect(guard.filter("forbidden")).toBeNull(); // Late close after navigating away.
  });

  it("a failed leave gives back a held-back fatal (it was real)", () => {
    const guard = createLeaveGuard();
    guard.start();
    expect(guard.filter("forbidden")).toBeNull();
    expect(guard.failed()).toBe("forbidden");
    expect(guard.filter("forbidden")).toBe("forbidden");
  });

  it("passes everything through when not leaving, and other reasons always", () => {
    const guard = createLeaveGuard();
    expect(guard.filter("forbidden")).toBe("forbidden");
    guard.start();
    expect(guard.filter("not_found")).toBe("not_found");
    expect(guard.failed()).toBeNull();
  });
});

describe("fatalOutcome", () => {
  it("the owner's own tab goes to the dashboard when the canvas is deleted", () => {
    expect(fatalOutcome("not_found", "OWNER")).toEqual({ kind: "dashboard" });
  });

  it("others see 'deleted by the owner'; a removed member sees no access", () => {
    expect(fatalOutcome("not_found", "EDITOR")).toEqual({
      kind: "panel",
      title: "Canvas deleted",
      text: "This canvas was deleted by the owner.",
    });
    expect(fatalOutcome("forbidden", "VIEWER")).toEqual({
      kind: "panel",
      title: "No access",
      text: "You no longer have access to this canvas.",
    });
  });

  it("a refused (re)join is neutral: deleted or removed cannot be told apart (anti-probing 4404)", () => {
    expect(fatalOutcome("unavailable", "EDITOR")).toEqual({
      kind: "panel",
      title: "Canvas unavailable",
      text: "This canvas isn't available anymore. It may have been deleted, or your access may have been removed.",
    });
    // The owner is never removed: for them it can only be a deletion (another tab).
    expect(fatalOutcome("unavailable", "OWNER")).toEqual({ kind: "dashboard" });
  });
});

describe("optimistic (role select, Remove)", () => {
  it("shows the new value before the request answers, and keeps it on success", async () => {
    const shown: string[][] = [];
    const set = (list: Member[]) => shown.push(list.map((m) => `${m.userId}:${m.role}`));
    let finish: (value: string) => void = () => undefined;
    const pending = optimistic(
      set,
      [owner, eddie],
      withRole([owner, eddie], "e", "VIEWER"),
      () => new Promise<string>((resolve) => (finish = resolve)),
    );
    expect(shown).toEqual([["o:OWNER", "e:VIEWER"]]);
    finish("ok");
    await expect(pending).resolves.toBe("ok");
    expect(shown).toHaveLength(1);
  });

  it("rolls back to the previous list on failure and rethrows", async () => {
    const shown: string[][] = [];
    const set = (list: Member[]) => shown.push(list.map((m) => m.role));
    const failure = new ApiError("FORBIDDEN", 403, "no");
    await expect(
      optimistic(set, [owner, eddie], withRole([owner, eddie], "e", "VIEWER"), async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(shown).toEqual([
      ["OWNER", "VIEWER"],
      ["OWNER", "EDITOR"],
    ]);
  });
});
