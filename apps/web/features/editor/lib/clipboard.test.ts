import { createElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import {
  CLIPBOARD_TYPE,
  ClipboardMemory,
  MAX_CLIPBOARD_BYTES,
  MAX_PASTE_ELEMENTS,
  clipboardTooLarge,
  PASTE_OFFSET_PX,
  parseClipboard,
  serializeClipboard,
} from "./clipboard";

const rect = (id: string) => createElement({ type: "rectangle", id, width: 10, height: 10 });

describe("serializeClipboard and parseClipboard", () => {
  it("round-trips elements with the type marker and version", () => {
    const text = serializeClipboard([rect("a"), rect("b")]);
    expect(JSON.parse(text)).toMatchObject({ type: CLIPBOARD_TYPE, version: 1 });
    expect(parseClipboard(text)?.map((el) => el.id)).toEqual(["a", "b"]);
  });

  it("ignores foreign text and other JSON", () => {
    expect(parseClipboard("hello world")).toBeNull();
    expect(parseClipboard(JSON.stringify({ elements: [rect("a")] }))).toBeNull();
    expect(
      parseClipboard(JSON.stringify({ type: "excalidraw", version: 1, elements: [rect("a")] })),
    ).toBeNull();
  });

  it("ignores unknown versions", () => {
    expect(
      parseClipboard(JSON.stringify({ type: CLIPBOARD_TYPE, version: 2, elements: [rect("a")] })),
    ).toBeNull();
  });

  it("ignores text over 5 MB without parsing it", () => {
    expect(MAX_CLIPBOARD_BYTES).toBe(5 * 1024 * 1024);
    const huge = serializeClipboard([rect("a")]) + " ".repeat(MAX_CLIPBOARD_BYTES);
    expect(parseClipboard(huge)).toBeNull();
    // Multi-byte characters count as bytes, not characters.
    const wide = JSON.stringify({
      type: CLIPBOARD_TYPE,
      version: 1,
      elements: [],
      pad: "é".repeat(MAX_CLIPBOARD_BYTES / 2 + 10),
    });
    expect(parseClipboard(wide)).toBeNull();
  });

  it("clipboardTooLarge: copy refuses what paste would ignore (counted in UTF-8 bytes)", () => {
    expect(clipboardTooLarge("a".repeat(MAX_CLIPBOARD_BYTES))).toBe(false);
    expect(clipboardTooLarge("a".repeat(MAX_CLIPBOARD_BYTES + 1))).toBe(true);
    expect(clipboardTooLarge("é".repeat(MAX_CLIPBOARD_BYTES / 2))).toBe(false);
    expect(clipboardTooLarge("é".repeat(MAX_CLIPBOARD_BYTES / 2 + 1))).toBe(true);
  });

  it("drops invalid elements and keeps the valid ones; nothing valid is null", () => {
    const text = JSON.stringify({
      type: CLIPBOARD_TYPE,
      version: 1,
      elements: [rect("a"), { id: "bad" }, { ...rect("c"), opacity: 900 }],
    });
    expect(parseClipboard(text)?.map((el) => el.id)).toEqual(["a"]);
    expect(
      parseClipboard(
        JSON.stringify({ type: CLIPBOARD_TYPE, version: 1, elements: [{ id: "bad" }] }),
      ),
    ).toBeNull();
  });

  it(`caps the number of pasted elements at ${MAX_PASTE_ELEMENTS}`, () => {
    expect(MAX_PASTE_ELEMENTS).toBe(1000);
    const many = Array.from({ length: 1200 }, (_, i) => rect(`e${i}`));
    expect(parseClipboard(serializeClipboard(many))).toHaveLength(1000);
  });
});

describe("ClipboardMemory (in-memory fallback and paste offsets)", () => {
  it(`each paste of the same content moves another ${PASTE_OFFSET_PX} px`, () => {
    const memory = new ClipboardMemory();
    memory.remember("A");
    expect(memory.nextPasteStep("A")).toBe(1);
    expect(memory.nextPasteStep("A")).toBe(2);
    expect(memory.nextPasteStep("A")).toBe(3);
  });

  it("a new copy resets the offset", () => {
    const memory = new ClipboardMemory();
    memory.remember("A");
    memory.nextPasteStep("A");
    memory.nextPasteStep("A");
    memory.remember("B");
    expect(memory.nextPasteStep("B")).toBe(1);
  });

  it("content copied elsewhere (different text) starts again at one step", () => {
    const memory = new ClipboardMemory();
    memory.remember("A");
    memory.nextPasteStep("A");
    expect(memory.nextPasteStep("from another tab")).toBe(1);
    expect(memory.nextPasteStep("from another tab")).toBe(2);
  });

  it("keeps the last copied text for when the system clipboard is unavailable", () => {
    const memory = new ClipboardMemory();
    expect(memory.text).toBeNull();
    memory.remember("A");
    expect(memory.text).toBe("A");
  });
});

describe("image elements on the clipboard", () => {
  const src = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";
  const image = createElement({ type: "image", id: "i", src, width: 10, height: 10 });

  it("keeps the src through copy and paste (also into another canvas)", () => {
    expect(parseClipboard(serializeClipboard([image]))).toEqual([image]);
  });

  it("drops an image whose src is not strict base64 and keeps the rest", () => {
    const bad = { ...image, id: "bad", src: `${src}!!!!` };
    const text = serializeClipboard([bad, rect("ok")]);
    expect(parseClipboard(text)?.map((el) => el.id)).toEqual(["ok"]);
  });
});
