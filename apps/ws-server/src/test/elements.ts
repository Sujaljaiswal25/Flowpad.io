import type { CanvasElement } from "@repo/common";

/** A valid rectangle for tests. */
export function rect(id: string, overrides: Partial<CanvasElement> = {}): CanvasElement {
  return {
    type: "rectangle",
    id,
    x: 0,
    y: 0,
    width: 10,
    height: 10,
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
    versionNonce: 100,
    isDeleted: false,
    updatedAt: Date.parse("2026-10-18T12:00:00Z"),
    ...overrides,
  } as CanvasElement;
}

export const rects = (count: number, prefix = "e", overrides: Partial<CanvasElement> = {}) =>
  Array.from({ length: count }, (_, i) => rect(`${prefix}${i}`, overrides));
