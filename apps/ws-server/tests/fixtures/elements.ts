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

/** A tiny but valid PNG data URI (signature plus one byte, whole base64 quads). */
export const PNG_SRC = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]).toString("base64")}AAAA`;

/** srcs that must never get past the schema (LLD 3.1): not a data URI, wrong type, wrong signature, too long. */
export const MALICIOUS_SRCS = [
  "javascript:alert(1)",
  "https://evil.example/tracker.png",
  `data:image/svg+xml;base64,${Buffer.from('<svg onload="alert(1)"/>').toString("base64")}`,
  `data:image/png;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0]).toString("base64")}`,
  `${PNG_SRC}${"A".repeat(500_000)}`,
  `${PNG_SRC}!!!!`, // a valid head, then a body that is not base64
];

/** A valid image element for tests. */
export function image(id: string, src: string = PNG_SRC): CanvasElement {
  return { ...rect(id), type: "image", strokeWidth: 0, src } as CanvasElement;
}
