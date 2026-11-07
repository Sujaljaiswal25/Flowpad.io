import { IMAGE_MAX_DISPLAY_SIZE, MAX_IMAGES_PER_CANVAS } from "@repo/common";
import { describe, expect, it } from "vitest";
import {
  filesFrom,
  imageLimitMessage,
  imagePlacement,
  insertImagesMessage,
  viewCenter,
} from "./insert-images";

describe("viewCenter and imagePlacement", () => {
  it("centers on the view in scene coordinates", () => {
    expect(viewCenter({ x: 100, y: 50, scale: 2 }, { width: 800, height: 600 })).toEqual({
      x: 150,
      y: 125,
    });
  });

  it("caps the display size at the max, or 60% of the shorter view side at this zoom", () => {
    expect(imagePlacement({ x: 0, y: 0, scale: 1 }, { width: 3000, height: 2000 })).toEqual({
      maxSize: IMAGE_MAX_DISPLAY_SIZE,
      step: 20,
    });
    expect(imagePlacement({ x: 0, y: 0, scale: 2 }, { width: 1000, height: 600 })).toEqual({
      maxSize: 180,
      step: 10,
    });
  });
});

describe("filesFrom", () => {
  const file = (name: string) => new File(["x"], name, { type: "image/png" });
  const list = (files: File[]) => files as unknown as FileList;
  const items = (entries: { kind: string; file: File | null }[]) =>
    entries.map((e) => ({
      kind: e.kind,
      getAsFile: () => e.file,
    })) as unknown as DataTransferItemList;

  it("takes files first, else file items", () => {
    const a = file("a.png");
    const b = file("b.png");
    expect(filesFrom({ files: list([a]), items: items([{ kind: "file", file: b }]) })).toEqual([a]);
    expect(
      filesFrom({
        files: list([]),
        items: items([
          { kind: "string", file: null },
          { kind: "file", file: b },
        ]),
      }),
    ).toEqual([b]);
    expect(filesFrom(null)).toEqual([]);
  });
});

describe("insert messages", () => {
  const base = { files: 1, inserted: 1, overCap: 0, errors: [], cap: MAX_IMAGES_PER_CANVAS };

  it("says nothing when everything went in", () => {
    expect(insertImagesMessage(base)).toBeNull();
  });

  it("names how many were skipped at the cap", () => {
    expect(insertImagesMessage({ ...base, files: 5, inserted: 3, overCap: 2 })).toBe(
      "Image limit reached (20 per canvas): 2 images skipped.",
    );
    expect(insertImagesMessage({ ...base, files: 1, inserted: 0, overCap: 1 })).toBe(
      "This canvas already has 20 images, the most allowed.",
    );
  });

  it("adds a sign-in hint on guest canvases", () => {
    expect(imageLimitMessage(5, 1, 4)).toBe(
      "Image limit reached (5 per canvas): 1 image skipped. Sign in to add up to 20.",
    );
  });

  it("shows a single file's error as it is, and counts errors for several", () => {
    expect(insertImagesMessage({ ...base, inserted: 0, errors: ["Bad file."] })).toBe("Bad file.");
    expect(
      insertImagesMessage({ ...base, files: 3, inserted: 1, errors: ["Bad file.", "Other."] }),
    ).toBe("2 of 3 files could not be inserted. Bad file.");
  });
});
