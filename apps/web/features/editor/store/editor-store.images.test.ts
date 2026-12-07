import { MAX_IMAGES_PER_CANVAS, MAX_SCENE_ELEMENTS, createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it, vi } from "vitest";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { fakeMeasure } from "@/shared/test/fake-measure";
import { insertImageFiles } from "../lib/images/insert-image-files";
import { IMAGE_CAP_REFUSED } from "../lib/images/insert-images";
import type { LoadImageResult } from "../lib/images/load-image";
import { createEditorStore } from "./editor-store";
import type { EditorStoreApi } from "./editor-store";

// Image insert (PRD ED-3): one commit, one undo step, caps, refusals.

const SIZE = { width: 1200, height: 800 };
const SRC = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";
const image = (width = 200, height = 100, src = SRC) => ({ src, width, height });

function setup(
  initial: CanvasElement[] = [],
  options: { load?: boolean; maxImages?: number; role?: "EDITOR" | "VIEWER" } = {},
) {
  const sent: CanvasElement[][] = [];
  const adapter: SyncAdapter = {
    status: "saved",
    load: async () => [],
    sendElements: vi.fn((elements: CanvasElement[]) => {
      sent.push(elements);
    }),
    subscribeStatus: () => () => {},
    dispose: () => {},
  };
  const store = createEditorStore(adapter, {
    measureText: fakeMeasure,
    waitForLoad: true,
    maxImages: options.maxImages,
  });
  if (options.load !== false) store.getState().hydrate(initial);
  store.getState().setRole(options.role ?? "EDITOR");
  store.getState().setViewSize(SIZE);
  return { store, sent };
}

const liveImages = (store: EditorStoreApi) =>
  [...store.getState().elements.values()].filter((el) => el.type === "image" && !el.isDeleted);
const existingImage = (id: string, isDeleted = false) =>
  createElement({ type: "image", id, src: SRC, width: 10, height: 10, isDeleted });

describe("insertImages", () => {
  it("inserts several images in ONE commit with ONE undo step, selected, cascaded", () => {
    const { store, sent } = setup();
    store.setState({ tool: "rectangle", toolLocked: true });
    const result = store.getState().insertImages([image(), image(), image()], { x: 0, y: 0 });
    expect(result).toEqual({ status: "inserted", count: 3, skipped: 0, invalid: 0 });
    expect(sent).toHaveLength(1);
    expect(store.getState().history.undoStack).toHaveLength(1);
    const placed = sent[0]!;
    expect(placed.map((el) => [el.x, el.y])).toEqual([
      [-100, -50],
      [-80, -30],
      [-60, -10],
    ]);
    expect(placed.every((el) => el.type === "image" && el.src === SRC && el.version === 1)).toBe(
      true,
    );
    expect(placed.map((el) => el.zIndex)).toEqual([1, 2, 3]);
    expect(placed[0]?.strokeWidth).toBe(0);
    expect([...store.getState().selectedIds]).toEqual(placed.map((el) => el.id));
    expect(store.getState().tool).toBe("selection");
    expect(store.getState().toolLocked).toBe(false);

    store.getState().undo();
    expect(liveImages(store)).toHaveLength(0);
    store.getState().redo();
    expect(liveImages(store)).toHaveLength(3);
  });

  it("centers on the view without a point, fitted to the view at the current zoom", () => {
    const { store } = setup();
    store.getState().setViewport({ x: 0, y: 0, scale: 2 });
    store.getState().insertImages([image(2000, 1000)]);
    const [el] = liveImages(store);
    // View center (300, 200) in scene units; 60% of 800 px at 2x = 240 scene units.
    expect(el).toMatchObject({ x: 180, y: 140, width: 240, height: 120 });
  });

  it("stops at the image cap (live images only) and counts the rest as skipped", () => {
    const initial = [existingImage("a"), existingImage("b"), existingImage("gone", true)];
    const { store, sent } = setup(initial, { maxImages: 4 });
    expect(store.getState().canInsertImages()).toEqual({ status: "ok", slots: 2 });
    const result = store.getState().insertImages([image(), image(), image()]);
    expect(result).toEqual({ status: "inserted", count: 2, skipped: 1, invalid: 0 });
    expect(sent).toHaveLength(1);
    expect(store.getState().canInsertImages()).toEqual({ status: "limit" });
    expect(store.getState().insertImages([image()])).toEqual({
      status: "limit",
      count: 0,
      skipped: 1,
      invalid: 0,
    });
  });

  it("defaults to the signed-in cap", () => {
    expect(setup().store.getState().imageCap).toBe(MAX_IMAGES_PER_CANVAS);
  });

  it("drops images whose src or size is invalid", () => {
    const { store } = setup();
    const result = store
      .getState()
      .insertImages([
        image(10, 10, "data:image/svg+xml;base64,PHN2Zz4="),
        image(10, 10, `${SRC}<x>`),
        image(0, 10),
        image(Number.NaN, 10),
        image(),
      ]);
    expect(result).toEqual({ status: "inserted", count: 1, skipped: 0, invalid: 4 });
    expect(store.getState().insertImages([image(0, 0)]).status).toBe("invalid");
  });

  it("is refused during a gesture, before the first load, and over the scene cap", () => {
    const busy = setup();
    busy.store.getState().beginHistoryGroup();
    expect(busy.store.getState().canInsertImages()).toEqual({ status: "busy" });
    expect(busy.store.getState().insertImages([image()]).status).toBe("busy");

    const loading = setup([], { load: false });
    expect(loading.store.getState().canInsertImages()).toEqual({ status: "notLoaded" });
    expect(loading.store.getState().insertImages([image()]).status).toBe("notLoaded");

    const full = Array.from({ length: MAX_SCENE_ELEMENTS }, (_, i) =>
      createElement({ type: "rectangle", id: `r${i}`, width: 1, height: 1 }),
    );
    const crowded = setup(full);
    expect(crowded.store.getState().insertImages([image()]).status).toBe("tooMany");
    expect(crowded.sent).toHaveLength(0);
  });

  it("does nothing for a viewer", () => {
    const { store, sent } = setup([], { role: "VIEWER" });
    expect(store.getState().canInsertImages()).toEqual({ status: "readOnly" });
    expect(store.getState().insertImages([image()]).status).toBe("readOnly");
    expect(sent).toHaveLength(0);
  });
});

describe("insertImageFiles", () => {
  const file = (name: string) => new Blob([name]);
  const ok = (src = SRC): LoadImageResult => ({ ok: true, image: image(100, 100, src) });

  it("loads only as many files as there are slots, then reports the skipped ones", async () => {
    const { store, sent } = setup([], { maxImages: 2 });
    const load = vi.fn(async () => ok());
    const message = await insertImageFiles(store, [file("a"), file("b"), file("c")], null, load);
    expect(load).toHaveBeenCalledTimes(2);
    expect(sent).toHaveLength(1);
    expect(liveImages(store)).toHaveLength(2);
    expect(message).toBe("Image limit reached (2 per canvas): 1 image skipped.");
  });

  it("says when the canvas is already full, without reading any file", async () => {
    const { store } = setup([existingImage("a")], { maxImages: 1 });
    const load = vi.fn(async () => ok());
    expect(await insertImageFiles(store, [file("a")], null, load)).toBe(
      "This canvas already has 1 images, the most allowed.",
    );
    expect(load).not.toHaveBeenCalled();
  });

  it("inserts the good files and reports the bad ones", async () => {
    const { store, sent } = setup();
    const load = vi
      .fn<(file: Blob) => Promise<LoadImageResult>>()
      .mockResolvedValueOnce(ok())
      .mockResolvedValueOnce({
        ok: false,
        error: "Only PNG, JPEG, WebP and GIF images can be inserted.",
      });
    const message = await insertImageFiles(store, [file("a"), file("b")], { x: 0, y: 0 }, load);
    expect(sent).toHaveLength(1);
    expect(message).toBe(
      "1 of 2 files could not be inserted. Only PNG, JPEG, WebP and GIF images can be inserted.",
    );
  });

  it("re-checks at commit time: a gesture started while files were read", async () => {
    const { store, sent } = setup();
    const load = vi.fn(async () => {
      store.getState().beginHistoryGroup();
      return ok();
    });
    expect(await insertImageFiles(store, [file("a")], null, load)).toBe(
      "Finish the current action on the canvas first, then try again.",
    );
    expect(sent).toHaveLength(0);
  });

  it("re-checks at commit time: a downgrade to viewer while files were read", async () => {
    const { store, sent } = setup();
    const hints = store.getState().readOnlyHints;
    const load = vi.fn(async () => {
      store.getState().setRole("VIEWER");
      return ok();
    });
    expect(await insertImageFiles(store, [file("a")], null, load)).toBeNull();
    expect(sent).toHaveLength(0);
    expect(store.getState().readOnlyHints).toBe(hints + 1);
  });

  it("a viewer gets the View only hint and nothing is read", async () => {
    const { store } = setup([], { role: "VIEWER" });
    const load = vi.fn(async () => ok());
    const before = store.getState().readOnlyHints;
    expect(await insertImageFiles(store, [file("a")], null, load)).toBeNull();
    expect(load).not.toHaveBeenCalled();
    expect(store.getState().readOnlyHints).toBe(before + 1);
  });
});

describe("the image cap on copies (paste, duplicate, Alt-drag, import)", () => {
  const rect = (id: string) => createElement({ type: "rectangle", id, width: 10, height: 10 });
  /** Two live images (one deleted) and a rectangle, with a cap of 2: no image slot left. */
  const full = () =>
    setup([existingImage("a"), existingImage("b"), existingImage("gone", true), rect("r")], {
      maxImages: 2,
    });
  const select = (store: EditorStoreApi, ids: string[]) =>
    store.setState({ selectedIds: new Set(ids) });

  const expectRefused = (store: EditorStoreApi, sent: CanvasElement[][]) => {
    expect(sent).toHaveLength(0);
    expect(liveImages(store)).toHaveLength(2);
    expect(store.getState().history.undoStack).toHaveLength(0);
    expect(store.getState().historyGroup).toBeNull();
    expect(store.getState().activeIds.size).toBe(0);
  };

  it("says what guests and signed-in users can have", () => {
    expect(IMAGE_CAP_REFUSED).toContain("Guests can have 5");
    expect(IMAGE_CAP_REFUSED).toContain("signed-in users 20");
  });

  it("refuses a paste of the whole selection, not only its images", () => {
    const { store, sent } = full();
    const source = [existingImage("x"), rect("y")];
    expect(store.getState().pasteIntoScene(source, { x: 0, y: 0 })).toBe(false);
    expectRefused(store, sent);
    expect(store.getState().elements.size).toBe(4);
    expect(store.getState().notice?.text).toBe(IMAGE_CAP_REFUSED);
  });

  it("refuses duplicate", () => {
    const { store, sent } = full();
    select(store, ["a"]);
    expect(store.getState().duplicateSelected()).toBe(false);
    expectRefused(store, sent);
    expect(store.getState().notice?.text).toBe(IMAGE_CAP_REFUSED);
  });

  it("counts live images only: a tombstone leaves its slot free", () => {
    const { store } = setup([existingImage("a"), existingImage("gone", true)], { maxImages: 2 });
    select(store, ["a"]);
    expect(store.getState().duplicateSelected()).toBe(true);
    expect(liveImages(store)).toHaveLength(2);
  });

  it("still copies elements without images on a full canvas", () => {
    const { store } = full();
    select(store, ["r"]);
    expect(store.getState().duplicateSelected()).toBe(true);
    expect(store.getState().notice).toBeNull();
  });

  it("cancels a refused Alt-drag cleanly: no move, no activeIds, no open history group", () => {
    const { store, sent } = full();
    select(store, ["a", "r"]);
    store.getState().beginMove(["a", "r"], { duplicate: true });
    expect(store.getState().move).toBeNull();
    expect(store.getState().isBusy()).toBe(false);
    expect(store.getState().notice?.text).toBe(IMAGE_CAP_REFUSED);
    // The rest of the pointer gesture does nothing: the originals never move.
    store.getState().updateMove({ dx: 50, dy: 50 });
    store.getState().endMove();
    expectRefused(store, sent);
    expect([...store.getState().selectedIds]).toEqual(["a", "r"]);
    expect(store.getState().elements.get("a")?.x).toBe(0);
  });

  it("a plain move of images on a full canvas still works", () => {
    const { store } = full();
    store.getState().beginMove(["a"]);
    store.getState().updateMove({ dx: 5, dy: 0 });
    store.getState().endMove();
    expect(store.getState().elements.get("a")?.x).toBe(5);
  });

  it("refuses an import that adds past the cap", () => {
    const { store, sent } = full();
    expect(store.getState().importScene([existingImage("x")], "add", { x: 0, y: 0 })).toBe(
      "tooManyImages",
    );
    expectRefused(store, sent);
  });

  it("counts only the file on Replace, since the old elements are removed", () => {
    const { store } = full();
    const two = [existingImage("x"), existingImage("y")];
    expect(store.getState().importScene(two, "replace", { x: 0, y: 0 })).toBe("imported");
    expect(liveImages(store)).toHaveLength(2);
    const three = [...two, existingImage("z")];
    expect(store.getState().importScene(three, "replace", { x: 0, y: 0 })).toBe("tooManyImages");
    expect(liveImages(store)).toHaveLength(2);
  });
});
