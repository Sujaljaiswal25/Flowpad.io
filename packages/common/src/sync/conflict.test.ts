import { describe, expect, it } from "vitest";
import {
  bumpBase,
  changedBySomeoneElse,
  classifyRemote,
  keepHeld,
  localVersionOf,
} from "./conflict.js";
import type { CanvasElement } from "../elements/element.js";
import { createElement } from "../elements/element-factory.js";

const el = (version: number, versionNonce: number, isDeleted = false) =>
  ({
    ...createElement({ type: "rectangle", id: "a" }),
    version,
    versionNonce,
    isDeleted,
  }) as CanvasElement;

describe("classifyRemote (CLAUDE.md rule 18)", () => {
  const cases: [string, CanvasElement | undefined, CanvasElement, boolean, string][] = [
    ["new element, idle", undefined, el(1, 5), false, "apply"],
    ["newer version, idle", el(1, 5), el(2, 9), false, "apply"],
    ["stale version, idle", el(3, 5), el(2, 1), false, "ignore"],
    ["equal version, lower nonce, idle", el(2, 5), el(2, 1), false, "apply"],
    ["equal version, higher nonce, idle", el(2, 5), el(2, 9), false, "ignore"],
    ["newer edit, active", el(1, 5), el(2, 9), true, "hold"],
    ["newer tombstone, active", el(1, 5), el(2, 9, true), true, "deleteWins"],
    ["tie-winning tombstone, active", el(2, 5), el(2, 1, true), true, "deleteWins"],
    [
      "stale tombstone, active (my commits already beat it)",
      el(3, 5),
      el(2, 1, true),
      true,
      "ignore",
    ],
    ["stale edit, active", el(3, 5), el(2, 1), true, "ignore"],
    ["newer tombstone, idle", el(1, 5), el(2, 9, true), false, "apply"],
  ];
  it.each(cases)("%s", (_name, stored, incoming, active, expected) => {
    expect(classifyRemote(stored, incoming, active)).toBe(expected);
  });
});

describe("keepHeld", () => {
  const cases: [string, CanvasElement | undefined, CanvasElement, "held" | "incoming"][] = [
    ["nothing held yet", undefined, el(2, 5), "incoming"],
    ["higher version replaces", el(2, 5), el(3, 9), "incoming"],
    ["lower version is ignored", el(3, 5), el(2, 1), "held"],
    ["equal version: lower nonce wins", el(2, 5), el(2, 1), "incoming"],
    ["equal version: higher nonce loses", el(2, 5), el(2, 9), "held"],
  ];
  it.each(cases)("%s", (_name, held, incoming, expected) => {
    expect(keepHeld(held, incoming)).toBe(expected === "held" ? held : incoming);
  });
});

describe("bumpBase", () => {
  const cases: [string, CanvasElement | undefined, CanvasElement | undefined, number | null][] = [
    ["nothing stored, nothing held", undefined, undefined, null],
    ["stored only", el(4, 5), undefined, 4],
    ["held above stored", el(1, 5), el(2, 9), 2],
    ["held below stored (my commits beat it)", el(5, 5), el(2, 9), 5],
    ["equal: the stored copy", el(2, 5), el(2, 1), 2],
  ];
  it.each(cases)("%s", (_name, stored, held, expected) => {
    expect(bumpBase(stored, held)?.version ?? null).toBe(expected);
  });

  it("returns the stored copy on equal versions (its nonce is what the bump avoids)", () => {
    const stored = el(2, 5);
    expect(bumpBase(stored, el(2, 1))).toBe(stored);
  });
});

describe("changedBySomeoneElse (undo and redo, LLD 8.9)", () => {
  const mine = el(3, 7);
  const myTomb = el(3, 7, true);
  const cases: [string, CanvasElement | undefined, CanvasElement, boolean][] = [
    ["still my last commit", mine, mine, false],
    ["someone edited it (newer version)", mine, el(4, 2), true],
    ["same version, other nonce (a tie-break winner)", mine, el(3, 1), true],
    ["someone deleted it", mine, el(4, 2, true), true],
    ["I deleted it, someone else's tombstone won the tie", myTomb, el(3, 1, true), false],
    ["I deleted it, someone revived it", myTomb, el(4, 2), true],
    ["never committed by me", undefined, mine, true],
  ];
  it.each(cases)("%s", (_name, last, current, expected) => {
    expect(changedBySomeoneElse(current, last && localVersionOf(last))).toBe(expected);
  });

  it("an element missing from the scene was not changed by anyone", () => {
    expect(changedBySomeoneElse(undefined, undefined)).toBe(false);
  });
});
