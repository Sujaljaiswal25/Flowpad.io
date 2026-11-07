import { describe, expect, it } from "vitest";
import type { CanvasElement } from "../elements/element.js";
import { createElement } from "../elements/element-factory.js";
import {
  MAX_COORDINATE,
  MAX_RAW_SCENE_ELEMENTS,
  MAX_SCENE_ELEMENTS,
  MAX_SCENE_FILE_BYTES,
  SCENE_FILE_TYPE,
  SCENE_FILE_VERSION,
  parseScene,
  serializeScene,
} from "./scene-file.js";

const rect = (id: string, extra: Partial<CanvasElement> = {}) =>
  createElement({ type: "rectangle", id, x: 10, y: 20, ...extra } as never) as CanvasElement;

const arrow = (id: string, extra: Partial<CanvasElement> = {}) =>
  createElement({
    type: "arrow",
    id,
    points: [
      [0, 0],
      [50, 20],
    ],
    ...extra,
  } as never) as CanvasElement;

const fileText = (elements: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type: SCENE_FILE_TYPE, version: SCENE_FILE_VERSION, elements, ...extra });

const NOW = new Date("2026-10-17T12:34:00.000Z");

describe("serializeScene", () => {
  it("builds the file object with marker, version, date and background", () => {
    const file = serializeScene([rect("a")], NOW);
    expect(file).toMatchObject({
      type: "excalclone",
      version: 1,
      source: "excalclone",
      exportedAt: "2026-10-17T12:34:00.000Z",
      appState: { viewBackgroundColor: "#ffffff" },
    });
    expect(file.elements).toHaveLength(1);
  });

  it("skips tombstones and sorts by zIndex", () => {
    const file = serializeScene(
      [
        rect("a", { zIndex: 3 }),
        rect("gone", { zIndex: 2, isDeleted: true }),
        rect("b", { zIndex: 1 }),
      ],
      NOW,
    );
    expect(file.elements.map((el) => el.id)).toEqual(["b", "a"]);
  });

  it("does not mutate its input", () => {
    const elements = [rect("b", { zIndex: 2 }), rect("a", { zIndex: 1 })];
    const snapshot = JSON.parse(JSON.stringify(elements)) as CanvasElement[];
    serializeScene(elements, NOW);
    expect(elements).toEqual(snapshot);
  });
});

describe("parseScene", () => {
  it("round trips a scene", () => {
    const elements = [
      rect("a", { zIndex: 1, groupIds: ["g"], text: "hi" }),
      arrow("b", {
        zIndex: 2,
        startBinding: { elementId: "a", anchor: [0.5, 1] },
        endArrowhead: "arrow",
      }),
    ];
    const result = parseScene(JSON.stringify(serializeScene(elements, NOW)));
    expect(result).toEqual({ elements, dropped: 0 });
  });

  it("accepts an empty scene", () => {
    expect(parseScene(JSON.stringify(serializeScene([], NOW)))).toEqual({
      elements: [],
      dropped: 0,
    });
  });

  it("drops invalid elements and counts them", () => {
    const result = parseScene(
      fileText([
        rect("ok"),
        { type: "rectangle", id: "x" },
        "nope",
        { ...rect("o"), opacity: 500 },
      ]),
    );
    expect(result.error).toBeUndefined();
    expect(result.elements.map((el) => el.id)).toEqual(["ok"]);
    expect(result.dropped).toBe(3);
  });

  it("drops elements with absurd or non-finite values", () => {
    const result = parseScene(
      fileText([
        rect("ok", { x: -MAX_COORDINATE, width: MAX_COORDINATE }),
        rect("far", { x: MAX_COORDINATE * 2 }),
        rect("wide", { width: -MAX_COORDINATE * 2 }),
        arrow("pts", {
          points: [
            [0, 0],
            [0, MAX_COORDINATE * 2],
          ],
        }),
      ]).replace('"y":20', '"y":1e999'), // first element: Infinity after JSON.parse
    );
    expect(result.elements.map((el) => el.id)).toEqual([]);
    expect(result.dropped).toBe(4);

    const fine = parseScene(fileText([rect("ok", { x: -MAX_COORDINATE, width: MAX_COORDINATE })]));
    expect(fine.elements).toHaveLength(1);
  });

  it("drops images with a malicious or broken src like any invalid element (task I.7)", () => {
    // "iVBORw0KGgoA" is the PNG signature plus one zero byte (whole base64 quads).
    const png = (body: string) => `data:image/png;base64,iVBORw0KGgoA${body}`;
    const image = (id: string, src: string) =>
      createElement({ type: "image", id, width: 10, height: 10, src } as never) as CanvasElement;
    const bad = [
      "javascript:alert(1)",
      "https://evil.example/tracker.png",
      "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIi8+", // <svg onload="alert(1)"/>
      "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==", // <script>alert(1)</script>
      "data:image/png;base64,/9j/4CBhIEpQRUc=", // JPEG bytes declared as PNG
      png(`AAAAAAAAAAAA"><script>alert(1)</script>`), // valid 24-char head, then not base64
      png("AAAA".repeat(125_000)), // over the 500,000 character limit
    ];
    const result = parseScene(
      fileText([image("ok", png("AAAA")), ...bad.map((src, i) => image(`bad${i}`, src))]),
    );
    expect(result.error).toBeUndefined();
    expect(result.elements.map((el) => el.id)).toEqual(["ok"]);
    expect(result.dropped).toBe(bad.length);
  });

  it("skips tombstones without counting them as dropped", () => {
    const result = parseScene(fileText([rect("a"), rect("b", { isDeleted: true })]));
    expect(result.elements.map((el) => el.id)).toEqual(["a"]);
    expect(result.dropped).toBe(0);
  });

  it("rejects text that is not JSON", () => {
    const result = parseScene("{ not json");
    expect(result.error).toMatch(/json/i);
    expect(result.elements).toEqual([]);
  });

  it("rejects the wrong type marker and a missing elements array", () => {
    expect(
      parseScene(JSON.stringify({ type: "excalidraw", version: 1, elements: [] })).error,
    ).toMatch(/not an excalclone/i);
    expect(parseScene(JSON.stringify({ type: SCENE_FILE_TYPE, version: 1 })).error).toMatch(
      /not an excalclone/i,
    );
    expect(parseScene("[]").error).toMatch(/not an excalclone/i);
  });

  it("rejects an unknown version", () => {
    const result = parseScene(fileText([rect("a")], { version: 2 }));
    expect(result.error).toMatch(/version 2/i);
    expect(result.elements).toEqual([]);
  });

  it("rejects more than the live element limit", () => {
    const many = Array.from({ length: MAX_SCENE_ELEMENTS + 1 }, (_, i) => rect(`e${i}`));
    expect(parseScene(fileText(many)).error).toMatch(/too many/i);
    expect(parseScene(fileText(many.slice(1))).error).toBeUndefined();
  });

  it("caps the raw array length before validating anything", () => {
    const raw = new Array(MAX_RAW_SCENE_ELEMENTS + 1).fill(0);
    const result = parseScene(fileText(raw));
    expect(result.error).toMatch(/too many/i);
    expect(result.dropped).toBe(0);
  });

  it("rejects text over the size limit, counting UTF-8 bytes", () => {
    expect(parseScene(" ".repeat(MAX_SCENE_FILE_BYTES + 1)).error).toMatch(/too large/i);
    // 4 million 3-byte characters: 12 MB in UTF-8 although the string is shorter than 10 M.
    expect(parseScene("€".repeat(4_000_000)).error).toMatch(/too large/i);
  });
});
