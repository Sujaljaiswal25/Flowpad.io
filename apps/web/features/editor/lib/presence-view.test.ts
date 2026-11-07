import { colorForUser } from "@repo/common";
import { describe, expect, it } from "vitest";
import type { Collaborator } from "@/shared/sync/sync-adapter";
import { initials, MAX_AVATARS, presenceView, type Collaborators } from "./presence-view";

describe("initials", () => {
  it("takes the first letter of a one-word name", () => {
    expect(initials("Asha")).toBe("A");
    expect(initials("asha")).toBe("A");
  });

  it("takes the first letters of the first and last words", () => {
    expect(initials("Asha Rao")).toBe("AR");
    expect(initials("Ben van Dyke")).toBe("BD");
  });

  it("ignores extra spaces, tabs and newlines", () => {
    expect(initials("   ben \t  van\n dyke  ")).toBe("BD");
    expect(initials("\u00a0Asha\u3000Rao ")).toBe("AR");
  });

  it('gives "?" for an empty or blank name', () => {
    expect(initials("")).toBe("?");
    expect(initials("   \t\n")).toBe("?");
  });

  it("never splits a surrogate pair", () => {
    expect(initials("𝒜lice")).toBe("𝒜");
    expect(initials("𝒜lice 𝔅ob")).toBe("𝒜𝔅");
    expect(initials("𠮷野 家")).toBe("𠮷家");
  });

  it("keeps a whole emoji, including ZWJ sequences, flags and skin tones", () => {
    expect(initials("🙂")).toBe("🙂");
    expect(initials("👩‍💻 Coder")).toBe("👩‍💻C");
    expect(initials("🇮🇳 Team")).toBe("🇮🇳T");
    expect(initials("👋🏽 Hi")).toBe("👋🏽H");
  });

  it("keeps combining marks with their letter", () => {
    expect(initials("e\u0301mile")).toBe("E\u0301");
  });

  it("returns plain text (markup in a name stays text when rendered)", () => {
    expect(initials("<img src=x onerror=alert(1)>")).toBe("<O");
  });
});

const others = (...names: string[]) =>
  new Map<string, Collaborator>(
    names.map((name) => [`u-${name}`, { name, color: colorForUser(`u-${name}`) }]),
  );

const SELF = { id: "u-me", name: "Sujal Jaiswal" };

describe("presenceView", () => {
  it("shows the current user first, as You, even when the map is empty", () => {
    const view = presenceView(new Map(), SELF);
    expect(view.shown).toEqual([
      {
        userId: "u-me",
        name: "Sujal Jaiswal",
        label: "You",
        initials: "SJ",
        color: colorForUser("u-me"),
        isSelf: true,
      },
    ]);
    expect(view.hidden).toEqual([]);
    expect(view.label).toBe("1 person here: You");
  });

  it("puts the current user first even when the map lists them later", () => {
    const map = others("Asha", "Ben");
    map.set("u-me", { name: "Sujal Jaiswal", color: colorForUser("u-me") });
    const view = presenceView(map, SELF);
    expect(view.shown.map((entry) => entry.label)).toEqual(["You", "Asha", "Ben"]);
    expect(view.label).toBe("3 people here: Asha, Ben, You");
  });

  it("uses the session for the current user and colorForUser for their color", () => {
    const map: Collaborators = new Map([["u-me", { name: "Old name", color: "#000000" }]]);
    const [self] = presenceView(map, SELF).shown;
    expect(self?.name).toBe("Sujal Jaiswal");
    expect(self?.color).toBe(colorForUser("u-me"));
  });

  it(`shows at most ${MAX_AVATARS} avatars, the rest as +N`, () => {
    const view = presenceView(others("A1", "A2", "A3", "A4", "A5", "A6", "A7"), SELF);
    expect(view.shown).toHaveLength(MAX_AVATARS);
    expect(view.shown[0]?.isSelf).toBe(true);
    expect(view.hidden.map((entry) => entry.name)).toEqual(["A5", "A6", "A7"]);
    expect(view.label).toBe("8 people here: A1, A2, A3, A4, You and 3 more");
  });

  it("shows exactly five without +N", () => {
    const view = presenceView(others("A1", "A2", "A3", "A4"), SELF);
    expect(view.shown).toHaveLength(5);
    expect(view.hidden).toEqual([]);
  });

  it('labels an unnamed user "Unnamed" and gives them "?"', () => {
    const [, other] = presenceView(others("  "), SELF).shown;
    expect(other?.label).toBe("Unnamed");
    expect(other?.initials).toBe("?");
  });

  it("replaces a color outside the palette with the user's own", () => {
    const map: Collaborators = new Map([["u-x", { name: "X", color: "red;background:url(x)" }]]);
    expect(presenceView(map, SELF).shown[1]?.color).toBe(colorForUser("u-x"));
  });

  it("strips control characters and bidi overrides from names", () => {
    const view = presenceView(others("\u202eAsha\u0000 Rao"), { id: "u-me", name: "Me\u2066" });
    expect(view.shown[1]?.label).toBe("Asha Rao");
    expect(view.shown[1]?.initials).toBe("AR");
    expect(view.shown[0]?.name).toBe("Me");
    expect(view.label).toBe("2 people here: Asha Rao, You");
  });
});
