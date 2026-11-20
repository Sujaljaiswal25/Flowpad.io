import { createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { fakeMeasure } from "@/shared/test/fake-measure";
import { createEditorStore } from "../store/editor-store";
import type { EditorStoreApi } from "../store/editor-store";
import {
  ClipboardMemory,
  MAX_CLIPBOARD_BYTES,
  MAX_PASTE_ELEMENTS,
  serializeClipboard,
} from "./clipboard";
import {
  COPIED_IN_APP_ONLY,
  NOTHING_TO_PASTE,
  copyToClipboard,
  cutToClipboard,
  pasteFromClipboard,
  readClipboardPayload,
} from "./clipboard-commands";
import type { ClipboardLike } from "./clipboard-commands";

// The context menu's copy, cut and paste (task U6.7): the async Clipboard API in place of the
// native events, with the SAME limits (clipboard-actions.ts): 5 MB of text, per-element
// validation, at most 1,000 elements, foreign text ignored, image checks.

const insertImageFiles = vi.hoisted(() => vi.fn(async () => null as string | null));
vi.mock("./images/insert-image-files", () => ({ insertImageFiles }));

const rect = (id: string, x = 0) =>
  createElement({ type: "rectangle", id, x, y: 0, width: 100, height: 60, zIndex: 1 });
const clip = (...elements: CanvasElement[]) => serializeClipboard(elements);

function setup(
  initial: CanvasElement[] = [rect("a"), rect("b", 200)],
  role: "EDITOR" | "VIEWER" = "EDITOR",
) {
  const adapter: SyncAdapter = {
    status: "saved",
    load: async () => [],
    sendElements: () => {},
    subscribeStatus: () => () => {},
    dispose: () => {},
  };
  const store = createEditorStore(adapter, { measureText: fakeMeasure, waitForLoad: true });
  store.getState().hydrate(initial);
  store.getState().setRole(role);
  store.getState().setViewSize({ width: 1200, height: 800 });
  return store;
}
const live = (store: EditorStoreApi) =>
  [...store.getState().elements.values()].filter((el) => !el.isDeleted);
const notice = (store: EditorStoreApi) => store.getState().notice?.text;

/** A ClipboardItem-like value: one blob per type. */
const item = (blobs: Record<string, Blob>) => ({
  types: Object.keys(blobs),
  getType: async (type: string) => blobs[type] as Blob,
});
const textBlob = (text: string) => new Blob([text], { type: "text/plain" });
const imageBlob = () => new Blob(["png"], { type: "image/png" });

let memory: ClipboardMemory;
beforeEach(() => {
  memory = new ClipboardMemory();
  insertImageFiles.mockClear();
});

describe("readClipboardPayload", () => {
  it("reads text and images from clipboard.read()", async () => {
    const image = imageBlob();
    const payload = await readClipboardPayload({
      read: async () => [item({ "text/plain": textBlob("hi"), "image/png": image })],
    });
    expect(payload?.text).toBe("hi");
    expect(payload?.files).toEqual([image]);
  });

  it("falls back to readText() when read() is refused (permission or support)", async () => {
    const payload = await readClipboardPayload({
      read: async () => {
        throw new Error("NotAllowedError");
      },
      readText: async () => "plain",
    });
    expect(payload).toEqual({ text: "plain", files: [] });
  });

  it("is null when the clipboard cannot be read at all (denied, or no API)", async () => {
    expect(await readClipboardPayload(undefined)).toBeNull();
    expect(
      await readClipboardPayload({
        readText: async () => {
          throw new Error("denied");
        },
      }),
    ).toBeNull();
    expect(await readClipboardPayload({})).toBeNull();
  });

  it("never reads a text blob over 5 MB", async () => {
    const huge = {
      size: MAX_CLIPBOARD_BYTES + 1,
      text: vi.fn(),
      type: "text/plain",
    } as unknown as Blob;
    const payload = await readClipboardPayload({
      read: async () => [item({ "text/plain": huge })],
    });
    expect(payload?.text).toBeNull();
    expect((huge as unknown as { text: ReturnType<typeof vi.fn> }).text).not.toHaveBeenCalled();
  });
});

describe("copyToClipboard and cutToClipboard", () => {
  it("copy writes our JSON to the system clipboard and remembers it", async () => {
    const store = setup();
    store.getState().setSelection(["a"]);
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    await copyToClipboard(store, memory, { writeText });
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('"a"'));
    expect(memory.text).toBe(writeText.mock.calls[0]?.[0]);
    expect(live(store)).toHaveLength(2);
  });

  it("cut writes, then deletes the selection", async () => {
    const store = setup();
    store.getState().setSelection(["a"]);
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    await cutToClipboard(store, memory, { writeText });
    expect(writeText).toHaveBeenCalledOnce();
    expect(live(store).map((el) => el.id)).toEqual(["b"]);
  });

  it("copy calls writeText before any await (it must run inside the click)", () => {
    const store = setup();
    store.getState().setSelection(["a"]);
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    void copyToClipboard(store, memory, { writeText });
    expect(writeText).toHaveBeenCalledOnce(); // synchronously, no tick has passed
  });

  it("a refused system clipboard still copies inside the app and says so", async () => {
    const store = setup();
    store.getState().setSelection(["a"]);
    await copyToClipboard(store, memory, {
      writeText: async () => {
        throw new Error("denied");
      },
    });
    expect(memory.text).not.toBeNull();
    expect(notice(store)).toBe(COPIED_IN_APP_ONLY);
  });

  it("no clipboard API at all: same fallback and message", async () => {
    const store = setup();
    store.getState().setSelection(["a"]);
    await copyToClipboard(store, memory, undefined);
    expect(notice(store)).toBe(COPIED_IN_APP_ONLY);
  });

  it("an empty selection copies and writes nothing", async () => {
    const store = setup();
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    await copyToClipboard(store, memory, { writeText });
    expect(writeText).not.toHaveBeenCalled();
  });

  it("a viewer's cut does nothing", async () => {
    const store = setup(undefined, "VIEWER");
    store.getState().setSelection(["a"]);
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    await cutToClipboard(store, memory, { writeText });
    expect(writeText).not.toHaveBeenCalled();
    expect(live(store)).toHaveLength(2);
  });
});

describe("pasteFromClipboard", () => {
  const readText = (text: string): ClipboardLike => ({ readText: async () => text });

  it("pastes our JSON from the system clipboard", async () => {
    const store = setup([]);
    await pasteFromClipboard(store, memory, readText(clip(rect("x"))));
    expect(live(store)).toHaveLength(1);
  });

  it("falls back to the in-app copy when the system clipboard cannot be read", async () => {
    const store = setup([]);
    memory.remember(clip(rect("x")));
    await pasteFromClipboard(store, memory, undefined);
    expect(live(store)).toHaveLength(1);
  });

  it("does NOT use the in-app copy when the system clipboard holds something else", async () => {
    const store = setup([]);
    memory.remember(clip(rect("x")));
    await pasteFromClipboard(store, memory, readText("text from another app"));
    expect(live(store)).toHaveLength(0);
    expect(notice(store)).toBe(NOTHING_TO_PASTE);
  });

  it("shows 'Nothing to paste' for foreign text, an empty clipboard and no copy at all", async () => {
    for (const clipboard of [readText("hello"), readText(""), undefined] as const) {
      const store = setup([]);
      await pasteFromClipboard(store, memory, clipboard);
      expect(notice(store)).toBe(NOTHING_TO_PASTE);
    }
  });

  it("ignores text over 5 MB without parsing it", async () => {
    const store = setup([]);
    const huge = " ".repeat(MAX_CLIPBOARD_BYTES + 1);
    await pasteFromClipboard(store, memory, readText(huge));
    expect(live(store)).toHaveLength(0);
    expect(notice(store)).toBe(NOTHING_TO_PASTE);
  });

  it("drops invalid elements and keeps the valid ones", async () => {
    const store = setup([]);
    const text = JSON.stringify({
      type: "excalclone-clipboard",
      version: 1,
      elements: [rect("ok"), { type: "rectangle", id: "bad" }, "junk"],
    });
    await pasteFromClipboard(store, memory, readText(text));
    expect(live(store)).toHaveLength(1);
  });

  it("pastes at most 1,000 elements", async () => {
    const store = setup([]);
    const many = Array.from({ length: MAX_PASTE_ELEMENTS + 50 }, (_, i) => rect(`r${i}`, i));
    await pasteFromClipboard(store, memory, readText(clip(...many)));
    expect(live(store)).toHaveLength(MAX_PASTE_ELEMENTS);
  });

  it("ignores an unknown clipboard version", async () => {
    const store = setup([]);
    const text = JSON.stringify({
      type: "excalclone-clipboard",
      version: 2,
      elements: [rect("x")],
    });
    await pasteFromClipboard(store, memory, readText(text));
    expect(live(store)).toHaveLength(0);
  });

  it("each paste of the same content lands one step further away", async () => {
    const store = setup([]);
    const clipboard = readText(clip(rect("x")));
    await pasteFromClipboard(store, memory, clipboard);
    await pasteFromClipboard(store, memory, clipboard);
    expect(new Set(live(store).map((el) => el.x)).size).toBe(2);
  });

  it("inserts clipboard images through insertImageFiles (its checks and caps apply)", async () => {
    const store = setup([]);
    const image = imageBlob();
    await pasteFromClipboard(store, memory, { read: async () => [item({ "image/png": image })] });
    expect(insertImageFiles).toHaveBeenCalledWith(store, [image], null);
  });

  it("our JSON wins over an image on the same clipboard", async () => {
    const store = setup([]);
    await pasteFromClipboard(store, memory, {
      read: async () => [
        item({ "text/plain": textBlob(clip(rect("x"))), "image/png": imageBlob() }),
      ],
    });
    expect(live(store)).toHaveLength(1);
    expect(insertImageFiles).not.toHaveBeenCalled();
  });

  it("shows the insert's own message for an image that cannot be inserted", async () => {
    const store = setup([]);
    insertImageFiles.mockResolvedValueOnce("Only PNG, JPEG, WebP and GIF images can be inserted.");
    await pasteFromClipboard(store, memory, {
      read: async () => [item({ "image/png": imageBlob() })],
    });
    expect(notice(store)).toBe("Only PNG, JPEG, WebP and GIF images can be inserted.");
  });

  it("a viewer's paste pastes nothing", async () => {
    const store = setup([], "VIEWER");
    await pasteFromClipboard(store, memory, readText(clip(rect("x"))));
    expect(live(store)).toHaveLength(0);
  });
});
