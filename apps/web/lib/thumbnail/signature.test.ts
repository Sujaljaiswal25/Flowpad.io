import { createElement, type CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { sceneSignature } from "./signature";

const rect = (id: string, extra: Partial<CanvasElement> = {}) =>
  createElement({ type: "rectangle", id, version: 1, versionNonce: 1, ...extra } as never);
const scene = (...elements: CanvasElement[]) => new Map(elements.map((e) => [e.id, e]));

describe("sceneSignature", () => {
  it("ignores insertion order and tombstones", () => {
    const a = rect("a");
    const b = rect("b");
    expect(sceneSignature(scene(a, b))).toBe(sceneSignature(scene(b, a)));
    expect(sceneSignature(scene(a, rect("gone", { isDeleted: true })))).toBe(
      sceneSignature(scene(a)),
    );
  });

  it("changes with any new version or nonce, and is empty for an empty scene", () => {
    const a = rect("a");
    expect(sceneSignature(scene({ ...a, version: 2 }))).not.toBe(sceneSignature(scene(a)));
    expect(sceneSignature(scene({ ...a, versionNonce: 9 }))).not.toBe(sceneSignature(scene(a)));
    expect(sceneSignature(scene())).toBe("");
    expect(sceneSignature(scene(rect("x", { isDeleted: true })))).toBe("");
  });
});
