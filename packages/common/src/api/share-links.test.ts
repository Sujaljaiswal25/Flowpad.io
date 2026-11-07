import { describe, expect, it } from "vitest";
import type { Role } from "./api-schemas.js";
import {
  checkShareExpiry,
  decideJoin,
  isLinkExpired,
  SHARE_LINK_MAX_EXPIRY_DAYS,
} from "./share-links.js";

const NOW = new Date("2026-10-20T12:00:00.000Z");
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);
const DAY = 86_400_000;

describe("isLinkExpired", () => {
  it("never expires without expiresAt", () => {
    expect(isLinkExpired(null, NOW)).toBe(false);
  });

  it("is expired exactly at expiresAt and after it, valid one second before", () => {
    expect(isLinkExpired(NOW, NOW)).toBe(true);
    expect(isLinkExpired(at(-1000), NOW)).toBe(true);
    expect(isLinkExpired(at(1000), NOW)).toBe(false);
  });
});

describe("decideJoin", () => {
  const viewerLink = { role: "VIEWER", expiresAt: null } as const;
  const editorLink = { role: "EDITOR", expiresAt: null } as const;

  it("creates a membership with the link's role for a new member", () => {
    expect(decideJoin(viewerLink, null, NOW)).toEqual({ kind: "create", role: "VIEWER" });
    expect(decideJoin(editorLink, null, NOW)).toEqual({ kind: "create", role: "EDITOR" });
  });

  it("upgrades a viewer through an editor link", () => {
    expect(decideJoin(editorLink, "VIEWER", NOW)).toEqual({ kind: "upgrade", role: "EDITOR" });
  });

  it("never downgrades: an editor joining a viewer link stays editor", () => {
    expect(decideJoin(viewerLink, "EDITOR", NOW)).toEqual({ kind: "keep", role: "EDITOR" });
  });

  it("keeps the same role on rejoin", () => {
    expect(decideJoin(viewerLink, "VIEWER", NOW)).toEqual({ kind: "keep", role: "VIEWER" });
    expect(decideJoin(editorLink, "EDITOR", NOW)).toEqual({ kind: "keep", role: "EDITOR" });
  });

  it("an owner joining their own link stays OWNER", () => {
    expect(decideJoin(editorLink, "OWNER", NOW)).toEqual({ kind: "keep", role: "OWNER" });
    expect(decideJoin(viewerLink, "OWNER", NOW)).toEqual({ kind: "keep", role: "OWNER" });
  });

  it("gives the same result for unknown, revoked (no row) and expired links", () => {
    const invalid = { kind: "invalid" };
    expect(decideJoin(null, null, NOW)).toEqual(invalid);
    expect(decideJoin(null, "VIEWER", NOW)).toEqual(invalid);
    expect(decideJoin({ role: "EDITOR", expiresAt: NOW }, null, NOW)).toEqual(invalid);
    expect(decideJoin({ role: "EDITOR", expiresAt: at(-1000) }, "VIEWER", NOW)).toEqual(invalid);
  });

  it("accepts a link that expires one second from now", () => {
    expect(decideJoin({ role: "VIEWER", expiresAt: at(1000) }, null, NOW)).toEqual({
      kind: "create",
      role: "VIEWER",
    });
  });

  it("treats a link with an OWNER role as invalid (never grants ownership)", () => {
    expect(decideJoin({ role: "OWNER" as Role, expiresAt: null }, null, NOW)).toEqual({
      kind: "invalid",
    });
  });
});

describe("checkShareExpiry", () => {
  it("accepts no expiry", () => {
    expect(checkShareExpiry(undefined, NOW)).toBeNull();
    expect(checkShareExpiry(null, NOW)).toBeNull();
  });

  it("accepts a future date up to the maximum", () => {
    expect(checkShareExpiry(at(1000).toISOString(), NOW)).toBeNull();
    expect(checkShareExpiry(at(SHARE_LINK_MAX_EXPIRY_DAYS * DAY).toISOString(), NOW)).toBeNull();
  });

  it("rejects now, the past and beyond the maximum", () => {
    expect(checkShareExpiry(NOW.toISOString(), NOW)).toEqual(expect.any(String));
    expect(checkShareExpiry(at(-1000).toISOString(), NOW)).toEqual(expect.any(String));
    expect(
      checkShareExpiry(at(SHARE_LINK_MAX_EXPIRY_DAYS * DAY + 1000).toISOString(), NOW),
    ).toEqual(expect.any(String));
  });
});
