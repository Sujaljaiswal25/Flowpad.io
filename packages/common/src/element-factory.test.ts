import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canvasElementSchema, elementTypeSchema } from "./element.js";
import type { CanvasElement } from "./element.js";
import { bumpElement, createElement, nextZIndex } from "./element-factory.js";

const NOW = new Date("2026-10-15T12:00:00Z");

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("createElement", () => {
  it("fills every default", () => {
    const element = createElement({ type: "rectangle" });
    expect(element).toEqual({
      id: expect.any(String),
      type: "rectangle",
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      angle: 0,
      strokeColor: "#1e1e1e",
      fillColor: "transparent",
      strokeWidth: 2,
      strokeStyle: "solid",
      opacity: 100,
      roundness: null,
      groupIds: [],
      zIndex: 1,
      locked: false,
      version: 1,
      versionNonce: expect.any(Number),
      isDeleted: false,
      updatedAt: NOW.getTime(),
    });
  });

  it.each(elementTypeSchema.options)("creates a valid %s element", (type) => {
    const element = createElement({ type });
    expect(element.type).toBe(type);
    expect(canvasElementSchema.parse(element)).toEqual(element);
  });

  it("uses the given values over the defaults", () => {
    const element = createElement({
      type: "text",
      id: "fixed-id",
      x: 10,
      y: 20,
      strokeColor: "#e03131",
      opacity: 50,
      text: "Hello",
      zIndex: 7,
    });
    expect(element).toMatchObject({
      id: "fixed-id",
      x: 10,
      y: 20,
      strokeColor: "#e03131",
      opacity: 50,
      text: "Hello",
      zIndex: 7,
      version: 1,
    });
  });

  it("generates a unique id for each element", () => {
    const ids = new Set(Array.from({ length: 1000 }, () => createElement({ type: "ellipse" }).id));
    expect(ids.size).toBe(1000);
  });

  it("uses an integer versionNonce", () => {
    expect(Number.isInteger(createElement({ type: "line" }).versionNonce)).toBe(true);
  });

  it("places the element above existing elements", () => {
    const existing = [
      createElement({ type: "rectangle", zIndex: 3 }),
      createElement({ type: "ellipse", zIndex: 5.5 }),
    ];
    expect(createElement({ type: "diamond" }, existing).zIndex).toBe(6.5);
  });

  it("does not share the groupIds array between elements", () => {
    const a = createElement({ type: "rectangle" });
    const b = createElement({ type: "rectangle" });
    expect(a.groupIds).not.toBe(b.groupIds);
  });
});

describe("bumpElement", () => {
  const original: CanvasElement = createElement({
    type: "rectangle",
    id: "a",
    x: 5,
    version: 4,
    versionNonce: 111,
    updatedAt: 0,
  });

  it("returns a copy and does not change the input", () => {
    const snapshot: unknown = JSON.parse(JSON.stringify(original));
    const bumped = bumpElement(original);
    expect(bumped).not.toBe(original);
    expect(original).toEqual(snapshot);
  });

  it("increments the version by one", () => {
    expect(bumpElement(original).version).toBe(5);
  });

  it("sets updatedAt to now", () => {
    vi.setSystemTime(NOW.getTime() + 5000);
    expect(bumpElement(original).updatedAt).toBe(NOW.getTime() + 5000);
  });

  it("sets a new integer versionNonce", () => {
    const bumped = bumpElement(original);
    expect(Number.isInteger(bumped.versionNonce)).toBe(true);
    expect(bumped.versionNonce).not.toBe(original.versionNonce);
  });

  it("picks a different nonce even if the random value repeats the old one", () => {
    const repeating = { ...original, versionNonce: 0 };
    vi.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(0.5);
    expect(bumpElement(repeating).versionNonce).not.toBe(0);
  });

  it("keeps every other field", () => {
    const bumped = bumpElement({ ...original, isDeleted: true });
    expect({ ...bumped, version: 0, versionNonce: 0, updatedAt: 0 }).toEqual({
      ...original,
      isDeleted: true,
      version: 0,
      versionNonce: 0,
      updatedAt: 0,
    });
  });

  it("returns a valid element", () => {
    expect(canvasElementSchema.safeParse(bumpElement(original)).success).toBe(true);
  });
});

describe("nextZIndex", () => {
  it("returns 1 for an empty scene", () => {
    expect(nextZIndex([])).toBe(1);
  });

  it("returns the highest zIndex plus one, including fractional values", () => {
    const elements = [1, 4.25, 2].map((zIndex) => createElement({ type: "rectangle", zIndex }));
    expect(nextZIndex(elements)).toBe(5.25);
  });

  it("counts tombstones, since undo can restore them", () => {
    const elements = [
      createElement({ type: "rectangle", zIndex: 2 }),
      createElement({ type: "rectangle", zIndex: 9, isDeleted: true }),
    ];
    expect(nextZIndex(elements)).toBe(10);
  });

  it("accepts Map values", () => {
    const element = createElement({ type: "rectangle", zIndex: 3 });
    expect(nextZIndex(new Map([[element.id, element]]).values())).toBe(4);
  });
});
