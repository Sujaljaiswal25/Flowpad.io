import { describe, expect, it } from "vitest";
import { createElement } from "./element-factory.js";
import type { CanvasElement } from "./element.js";
import { ELEMENT_LIMITS } from "./element.js";
import { MAX_SCENE_FILE_BYTES, parseScene, serializeScene } from "../io/scene-file.js";
import { MAX_CANVAS_BYTES } from "../sync/ws-messages.js";
import {
  IMAGE_SRC_TARGET_LENGTH,
  MAX_IMAGES_PER_CANVAS,
  checkImageDataUri,
  exceedsImageCap,
  imageSlotsLeft,
  imageTypeFromBytes,
  liveImageCount,
  placeImage,
  placeImages,
} from "./image.js";

// Test helpers: no Buffer or btoa in common (no Node or DOM types).
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function toBase64(bytes: readonly number[]): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const [a = 0, b = 0, c = 0] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63]! : "=";
    out += i + 2 < bytes.length ? B64[n & 63]! : "=";
  }
  return out;
}
const ascii = (s: string) => [...s].map((ch) => ch.charCodeAt(0));
const filler = (n: number) => Array.from({ length: n }, (_, i) => i % 251);

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const GIF = ascii("GIF89a");
const WEBP = [...ascii("RIFF"), 0x24, 0, 0, 0, ...ascii("WEBP"), ...ascii("VP8 ")];

const uri = (type: string, bytes: readonly number[]) =>
  `data:image/${type};base64,${toBase64(bytes)}`;
const png = uri("png", [...PNG, ...filler(40)]);
const jpeg = uri("jpeg", [...JPEG, ...filler(40)]);
const gif = uri("gif", [...GIF, ...filler(40)]);
const webp = uri("webp", [...WEBP, ...filler(40)]);

describe("imageTypeFromBytes", () => {
  it("recognizes the four signatures", () => {
    expect(imageTypeFromBytes(Uint8Array.from(PNG))).toBe("image/png");
    expect(imageTypeFromBytes(Uint8Array.from(JPEG))).toBe("image/jpeg");
    expect(imageTypeFromBytes(Uint8Array.from(GIF))).toBe("image/gif");
    expect(imageTypeFromBytes(Uint8Array.from(ascii("GIF87a")))).toBe("image/gif");
    expect(imageTypeFromBytes(Uint8Array.from(WEBP))).toBe("image/webp");
  });

  it("rejects other and truncated data", () => {
    expect(imageTypeFromBytes(Uint8Array.from(ascii("<svg xmlns")))).toBeNull();
    expect(imageTypeFromBytes(Uint8Array.from(PNG.slice(0, 5)))).toBeNull();
    // RIFF but not WEBP (a WAV file).
    expect(
      imageTypeFromBytes(Uint8Array.from([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WAVE")])),
    ).toBeNull();
    expect(imageTypeFromBytes(new Uint8Array())).toBeNull();
  });
});

describe("checkImageDataUri (the schema check, also run on insert and render)", () => {
  it.each([
    [png, "image/png"],
    [jpeg, "image/jpeg"],
    [gif, "image/gif"],
    [webp, "image/webp"],
  ])("accepts %#", (src, mimeType) => {
    expect(checkImageDataUri(src)).toEqual({ ok: true, mimeType });
  });

  it("rejects invalid base64 anywhere in the payload", () => {
    expect(checkImageDataUri(`${png.slice(0, -4)}A!AA`).ok).toBe(false);
    expect(checkImageDataUri(`${png}A`).ok).toBe(false); // length not a multiple of 4
    expect(checkImageDataUri(`${png.slice(0, 40)}=AAA${png.slice(44)}`).ok).toBe(false);
    expect(checkImageDataUri(`${png.slice(0, -4)}A===`).ok).toBe(false);
  });

  it("accepts padding at the end only", () => {
    const none = uri("png", [...PNG, ...filler(1)]); // 9 bytes: no padding
    const two = uri("png", [...PNG, ...filler(2)]); // 10 bytes: "=="
    const one = uri("png", [...PNG, ...filler(3)]); // 11 bytes: "="
    expect(two.endsWith("==")).toBe(true);
    expect(one.endsWith("=") && !one.endsWith("==")).toBe(true);
    for (const src of [none, one, two]) expect(checkImageDataUri(src).ok).toBe(true);
  });

  it("rejects other schemes and prefixes", () => {
    for (const src of [
      "",
      "javascript:alert(1)",
      "https://example.com/a.png",
      png.replace("data:image/png;", "data:image/png;charset=x;"),
      png.replace("data:image/png", "DATA:image/png"),
      png.slice(0, png.indexOf(",") + 5), // too short to hold a signature
    ]) {
      expect(checkImageDataUri(src).ok).toBe(false);
    }
  });

  it("rejects a renamed file and other types", () => {
    expect(checkImageDataUri(uri("gif", [...PNG, ...filler(20)])).ok).toBe(false);
    expect(checkImageDataUri(uri("png", [...JPEG, ...filler(20)])).ok).toBe(false);
    expect(checkImageDataUri(uri("svg+xml", ascii("<svg onload=alert(1)>"))).ok).toBe(false);
    expect(checkImageDataUri("data:text/html;base64,PHNjcmlwdD4=").ok).toBe(false);
  });

  it("enforces the length limit", () => {
    const prefix = "data:image/png;base64,";
    const head = toBase64([...PNG, 0, 0, 0, 0]); // 12 bytes, 16 chars
    /** The longest src with a payload of whole base64 quads that is at most `total`. */
    const src = (total: number) => {
      const payload = Math.floor((total - prefix.length) / 4) * 4;
      return prefix + head + "A".repeat(payload - head.length);
    };
    const max = ELEMENT_LIMITS.maxImageSrcLength;
    expect(src(max).length).toBeLessThanOrEqual(max);
    expect(checkImageDataUri(src(max)).ok).toBe(true);
    expect(src(max + 4).length).toBeGreaterThan(max);
    expect(checkImageDataUri(src(max + 4))).toEqual({
      ok: false,
      error: "tooLarge",
    });
  });
});

describe("placeImage", () => {
  it("keeps the natural size when it fits, centered on the point", () => {
    expect(placeImage({ width: 200, height: 100 }, { x: 50, y: 60 }, 800)).toEqual({
      x: -50,
      y: 10,
      width: 200,
      height: 100,
    });
  });

  it("scales down to fit the max size, keeping the aspect ratio", () => {
    expect(placeImage({ width: 1600, height: 400 }, { x: 0, y: 0 }, 800)).toEqual({
      x: -400,
      y: -100,
      width: 800,
      height: 200,
    });
    const tall = placeImage({ width: 300, height: 1200 }, { x: 0, y: 0 }, 600)!;
    expect(tall.height).toBe(600);
    expect(tall.width).toBe(150);
  });

  it("never enlarges a small image", () => {
    expect(placeImage({ width: 4, height: 2 }, { x: 0, y: 0 }, 800)?.width).toBe(4);
  });

  it("refuses sizes that are not positive and finite", () => {
    expect(placeImage({ width: 0, height: 10 }, { x: 0, y: 0 }, 800)).toBeNull();
    expect(placeImage({ width: Number.NaN, height: 10 }, { x: 0, y: 0 }, 800)).toBeNull();
    expect(placeImage({ width: 10, height: Infinity }, { x: 0, y: 0 }, 800)).toBeNull();
    expect(placeImage({ width: 10, height: 10 }, { x: 0, y: 0 }, 0)).toBeNull();
  });
});

describe("placeImages", () => {
  it("cascades each next image by the step", () => {
    const boxes = placeImages(
      [
        { width: 100, height: 100 },
        { width: 100, height: 100 },
        { width: 100, height: 50 },
      ],
      { x: 0, y: 0 },
      { maxSize: 800, step: 20 },
    );
    expect(boxes.map((b) => [b?.x, b?.y])).toEqual([
      [-50, -50],
      [-30, -30],
      [-10, 15],
    ]);
  });

  it("keeps a null for an invalid size without breaking the cascade", () => {
    const boxes = placeImages(
      [
        { width: 0, height: 0 },
        { width: 10, height: 10 },
      ],
      { x: 0, y: 0 },
      { maxSize: 800, step: 20 },
    );
    expect(boxes[0]).toBeNull();
    expect(boxes[1]).toEqual({ x: 15, y: 15, width: 10, height: 10 });
  });
});

describe("image count", () => {
  const image = (input: Partial<CanvasElement> = {}) =>
    createElement({ type: "image", src: png, ...input } as never) as CanvasElement;
  const scene = [
    image(),
    image(),
    image({ isDeleted: true }),
    createElement({ type: "rectangle" }),
  ];

  it("counts only live images", () => {
    expect(liveImageCount(scene)).toBe(2);
  });

  it("slots left never go below zero", () => {
    expect(imageSlotsLeft(scene, 5)).toBe(3);
    expect(imageSlotsLeft(scene, 2)).toBe(0);
    expect(imageSlotsLeft(scene, 1)).toBe(0);
  });
});

describe("exceedsImageCap", () => {
  const image = (input: Partial<CanvasElement> = {}) =>
    createElement({ type: "image", src: png, ...input } as never) as CanvasElement;
  const rect = () => createElement({ type: "rectangle" });
  const two = [image(), image()];

  it("allows up to the cap exactly and refuses one more", () => {
    expect(exceedsImageCap(two, [image()], 3)).toBe(false);
    expect(exceedsImageCap(two, [image(), image()], 3)).toBe(true);
    expect(exceedsImageCap([], [image(), image(), image()], 2)).toBe(true);
  });

  it("counts live images only, on both sides", () => {
    const tombstone = image({ isDeleted: true });
    expect(exceedsImageCap([image(), tombstone, rect()], [image(), tombstone, rect()], 2)).toBe(
      false,
    );
  });

  it("never refuses elements without images, even on a canvas already over the cap", () => {
    expect(exceedsImageCap([image(), image(), image()], [rect()], 2)).toBe(false);
    expect(exceedsImageCap([image(), image(), image()], [], 2)).toBe(false);
  });
});

describe("image caps fit the canvas and scene file limits (task I.7, LLD 8.10)", () => {
  const PREFIX = "data:image/png;base64,";
  // Exactly `length` characters: the PNG signature (plus a byte, whole quads), then "A"s.
  const src = (length: number) =>
    `${PREFIX}iVBORw0KGgoA${"A".repeat(Math.floor((length - PREFIX.length - 12) / 4) * 4)}`;
  const images = (srcLength: number) =>
    Array.from({ length: MAX_IMAGES_PER_CANVAS }, (_, i) =>
      createElement({
        type: "image",
        id: `img${i}`,
        width: 800,
        height: 600,
        strokeWidth: 0,
        src: src(srcLength),
        zIndex: i,
      } as never),
    );
  // What the WS server counts (JSON of the elements array) and what Save writes (indented file).
  const canvasBytes = (elements: CanvasElement[]) => JSON.stringify(elements).length;
  const fileBytes = (elements: CanvasElement[]) =>
    JSON.stringify(serializeScene(elements), null, 2).length;

  it("20 images at the insert target (300,000 chars) stay well under both caps", () => {
    const scene = images(IMAGE_SRC_TARGET_LENGTH);
    expect(scene.every((el) => el.type === "image" && checkImageDataUri(el.src ?? "").ok)).toBe(
      true,
    );
    expect(canvasBytes(scene)).toBeLessThan(6.1e6);
    expect(canvasBytes(scene)).toBeLessThan(MAX_CANVAS_BYTES);
    expect(fileBytes(scene)).toBeLessThan(MAX_SCENE_FILE_BYTES);
    expect(parseScene(JSON.stringify(serializeScene(scene), null, 2)).elements).toHaveLength(20);
  });

  it("even 20 images at the schema maximum (500,000 chars) still fit, with little room", () => {
    const scene = images(ELEMENT_LIMITS.maxImageSrcLength);
    expect(canvasBytes(scene)).toBeLessThan(MAX_CANVAS_BYTES);
    expect(fileBytes(scene)).toBeLessThan(MAX_SCENE_FILE_BYTES);
    // About 10.0 MB of the 10.49 MB (10 MiB) file limit: images leave ~470 KB for the rest.
    expect(MAX_SCENE_FILE_BYTES - fileBytes(scene)).toBeLessThan(500_000);
  });
});
