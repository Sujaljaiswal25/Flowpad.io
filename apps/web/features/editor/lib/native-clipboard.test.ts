import { createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { fakeMeasure } from "@/shared/test/fake-measure";
import { createEditorStore } from "../store/editor-store";
import type { EditorStoreApi } from "../store/editor-store";
import { ClipboardMemory, PASTE_OFFSET_PX, serializeClipboard } from "./clipboard";
import { createNativeClipboardHandlers } from "./native-clipboard";
import type { NativeClipboardEvent } from "./native-clipboard";

// The native copy, cut and paste paths (Ctrl/Cmd+C, X, V) behave as they did before the
// shared functions were extracted (task U6.7): these tests pin the rules that stay in the
// handlers (the focus guard, memory only without clipboardData, the viewer refusal,
// preventDefault only when acting) and the results through a real store.

const insertImageFiles = vi.hoisted(() => vi.fn(async () => null as string | null));
vi.mock("./images/insert-image-files", () => ({ insertImageFiles }));

const rect = (id: string, x = 0) =>
  createElement({ type: "rectangle", id, x, y: 0, width: 100, height: 60, zIndex: 1 });

function setup(
  initial: CanvasElement[] = [rect("a"), rect("b", 200)],
  role: "EDITOR" | "VIEWER" = "EDITOR",
) {
  const sent: CanvasElement[][] = [];
  const adapter: SyncAdapter = {
    status: "saved",
    load: async () => [],
    sendElements: (elements) => void sent.push(elements),
    subscribeStatus: () => () => {},
    dispose: () => {},
  };
  const store = createEditorStore(adapter, { measureText: fakeMeasure, waitForLoad: true });
  store.getState().hydrate(initial);
  store.getState().setRole(role);
  store.getState().setViewSize({ width: 1200, height: 800 });
  return { store, sent };
}

const live = (store: EditorStoreApi) =>
  [...store.getState().elements.values()].filter((el) => !el.isDeleted);

type FakeEvent = NativeClipboardEvent & {
  setData: Mock;
  preventDefault: Mock<() => void>;
};

/** A clipboard event with text/plain `text`; `text: undefined` is an event with NO clipboardData. */
function event(text?: string | null, files: File[] = []): FakeEvent {
  const setData = vi.fn();
  return {
    clipboardData:
      text === undefined
        ? null
        : ({
            setData,
            getData: (type: string) => (type === "text/plain" ? (text ?? "") : ""),
            files,
            items: [],
          } as unknown as DataTransfer),
    target: null,
    preventDefault: vi.fn<() => void>(),
    setData,
  };
}

let memory: ClipboardMemory;
let ignored: boolean;
beforeEach(() => {
  memory = new ClipboardMemory();
  ignored = false;
  insertImageFiles.mockClear();
});

const handlers = (store: EditorStoreApi) =>
  createNativeClipboardHandlers({ store, memory, ignore: () => ignored });

describe("native copy", () => {
  it("puts our JSON on the event, stops the browser's copy and remembers it", () => {
    const { store } = setup();
    store.getState().setSelection(["a"]);
    const e = event(null);
    handlers(store).onCopy(e);
    expect(e.setData).toHaveBeenCalledWith("text/plain", expect.stringContaining('"a"'));
    expect(e.preventDefault).toHaveBeenCalledOnce();
    expect(memory.text).toBe(e.setData.mock.calls[0]?.[1]);
  });

  it("does nothing (no preventDefault) with an empty selection", () => {
    const { store } = setup();
    const e = event(null);
    handlers(store).onCopy(e);
    expect(e.setData).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(memory.text).toBeNull();
  });

  it("is ignored while the guard says an overlay control or a text field has focus", () => {
    const { store } = setup();
    store.getState().setSelection(["a"]);
    ignored = true;
    const e = event(null);
    handlers(store).onCopy(e);
    expect(e.setData).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it("a viewer can copy", () => {
    const { store } = setup(undefined, "VIEWER");
    store.getState().setSelection(["a"]);
    const e = event(null);
    handlers(store).onCopy(e);
    expect(e.setData).toHaveBeenCalledOnce();
  });
});

describe("native cut", () => {
  it("copies and deletes the selection in one undo step", () => {
    const { store } = setup();
    store.getState().setSelection(["a"]);
    const e = event(null);
    handlers(store).onCut(e);
    expect(e.setData).toHaveBeenCalledOnce();
    expect(e.preventDefault).toHaveBeenCalledOnce();
    expect(live(store).map((el) => el.id)).toEqual(["b"]);
    expect(memory.text).not.toBeNull();
  });

  it("a viewer's cut is refused: the clipboard is untouched and the read-only hint shows", () => {
    const { store } = setup(undefined, "VIEWER");
    store.getState().setSelection(["a"]);
    const noteReadOnly = vi.spyOn(store.getState(), "noteReadOnly");
    const e = event(null);
    handlers(store).onCut(e);
    expect(e.preventDefault).toHaveBeenCalledOnce();
    expect(e.setData).not.toHaveBeenCalled();
    expect(noteReadOnly).toHaveBeenCalledOnce();
    expect(live(store)).toHaveLength(2);
  });

  it("is ignored while the guard says so (nothing deleted)", () => {
    const { store } = setup();
    store.getState().setSelection(["a"]);
    ignored = true;
    handlers(store).onCut(event(null));
    expect(live(store)).toHaveLength(2);
  });
});

describe("native paste", () => {
  const clip = (...elements: CanvasElement[]) => serializeClipboard(elements);

  it("pastes our JSON one step away and stops the browser's paste", () => {
    const { store } = setup([]);
    const e = event(clip(rect("x")));
    handlers(store).onPaste(e);
    expect(e.preventDefault).toHaveBeenCalledOnce();
    expect(live(store)).toHaveLength(1);
    expect(live(store)[0]?.x).toBe(PASTE_OFFSET_PX);
  });

  it("pasting the same content again lands one more step further", () => {
    const { store } = setup([]);
    const text = clip(rect("x"));
    handlers(store).onPaste(event(text));
    handlers(store).onPaste(event(text));
    const xs = live(store)
      .map((el) => el.x)
      .sort((p, q) => p - q);
    expect(xs).toEqual([PASTE_OFFSET_PX, PASTE_OFFSET_PX * 2]);
  });

  it("uses the in-memory copy ONLY when the event has no clipboardData", () => {
    const { store } = setup([]);
    memory.remember(clip(rect("x")));
    handlers(store).onPaste(event(undefined)); // no clipboardData: the memory stands in
    expect(live(store)).toHaveLength(1);
  });

  it("does NOT use the memory when the event has clipboardData with other content", () => {
    const { store } = setup([]);
    memory.remember(clip(rect("x")));
    const e = event("just some text from another app");
    handlers(store).onPaste(e);
    expect(live(store)).toHaveLength(0);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it("does NOT use the memory for an event whose clipboardData is empty either", () => {
    const { store } = setup([]);
    memory.remember(clip(rect("x")));
    const e = event(""); // clipboardData exists, text/plain is empty
    handlers(store).onPaste(e);
    expect(live(store)).toHaveLength(0);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it("ignores foreign text without preventDefault", () => {
    const { store } = setup([]);
    const e = event("hello");
    handlers(store).onPaste(e);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(insertImageFiles).not.toHaveBeenCalled();
  });

  it("inserts image files through insertImageFiles when the text is not ours", () => {
    const { store } = setup([]);
    const file = new Blob(["x"], { type: "image/png" }) as File;
    const e = event("", [file]);
    handlers(store).onPaste(e);
    expect(e.preventDefault).toHaveBeenCalledOnce();
    expect(insertImageFiles).toHaveBeenCalledWith(store, [file], null);
  });

  it("our JSON wins over image files on the same clipboard", () => {
    const { store } = setup([]);
    const file = new Blob(["x"], { type: "image/png" }) as File;
    handlers(store).onPaste(event(clip(rect("x")), [file]));
    expect(live(store)).toHaveLength(1);
    expect(insertImageFiles).not.toHaveBeenCalled();
  });

  it("a viewer's paste is refused: nothing pasted, the hint shows, the browser's paste stops", () => {
    const { store } = setup([], "VIEWER");
    const noteReadOnly = vi.spyOn(store.getState(), "noteReadOnly");
    const e = event(clip(rect("x")));
    handlers(store).onPaste(e);
    expect(e.preventDefault).toHaveBeenCalledOnce();
    expect(noteReadOnly).toHaveBeenCalledOnce();
    expect(live(store)).toHaveLength(0);
  });

  it("is ignored while the guard says so", () => {
    const { store } = setup([]);
    ignored = true;
    const e = event(clip(rect("x")));
    handlers(store).onPaste(e);
    expect(live(store)).toHaveLength(0);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });
});
