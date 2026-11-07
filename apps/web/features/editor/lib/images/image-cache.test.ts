import { describe, expect, it, vi } from "vitest";
import { ImageCache } from "./image-cache";

const png = (n: number) => `data:image/png;base64,iVBORw0KGgoAAAANSUhEUg${"A".repeat(n * 4)}==`;

function setup(maxIdle = 40) {
  const closes: string[] = [];
  const decode = vi.fn((src: string) =>
    Promise.resolve({ src, close: () => closes.push(src) } as unknown as ImageBitmap),
  );
  return { cache: new ImageCache(decode, maxIdle), decode, closes };
}

describe("ImageCache", () => {
  it("decodes each src once and shares the result", async () => {
    const { cache, decode } = setup();
    expect(cache.peek(png(1))).toEqual({ status: "loading" });
    await Promise.all([cache.request(png(1)), cache.request(png(1))]);
    expect(decode).toHaveBeenCalledOnce();
    expect(cache.peek(png(1)).status).toBe("ready");
    expect(cache.isReady(png(1))).toBe(true);
  });

  it("keeps the same entry object until the status changes (useSyncExternalStore)", async () => {
    const { cache } = setup();
    const before = cache.peek(png(1));
    expect(cache.peek(png(1))).toBe(before);
    await cache.request(png(1));
    const after = cache.peek(png(1));
    expect(after).not.toBe(before);
    expect(cache.peek(png(1))).toBe(after);
  });

  it("never decodes a src that fails the full check", async () => {
    const { cache, decode } = setup();
    for (const src of ["https://example.com/a.png", "data:image/svg+xml;base64,PHN2Zz4=", ""]) {
      expect(await cache.request(src)).toEqual({ status: "error" });
    }
    expect(decode).not.toHaveBeenCalled();
  });

  it("turns a decode failure into an error entry", async () => {
    const cache = new ImageCache(() => Promise.reject(new Error("corrupt")));
    expect(await cache.request(png(1))).toEqual({ status: "error" });
    expect(cache.isReady(png(1))).toBe(false);
  });

  it("notifies subscribers once decoded, and not after unsubscribing", async () => {
    const { cache } = setup();
    const kept = vi.fn();
    const dropped = vi.fn();
    cache.subscribe(png(1), kept);
    const unsubscribe = cache.subscribe(png(1), dropped);
    unsubscribe();
    await cache.ensureDecoded([png(1)]);
    expect(kept).toHaveBeenCalledOnce();
    expect(dropped).not.toHaveBeenCalled();
  });

  it("ensureDecoded waits for every src and never rejects", async () => {
    const { cache } = setup();
    await expect(cache.ensureDecoded([png(1), png(2), "bad"])).resolves.toBeUndefined();
    expect(cache.isReady(png(1)) && cache.isReady(png(2))).toBe(true);
  });

  it("evicts the oldest idle entries beyond the limit and closes their bitmaps", async () => {
    const { cache, closes } = setup(2);
    cache.subscribe(png(1), () => {}); // in use: never evicted
    await cache.ensureDecoded([png(1), png(2), png(3)]);
    await cache.request(png(4));
    expect(cache.isReady(png(1))).toBe(true);
    // Still loading when png(3) was added, so nothing went then; png(4) makes room for itself.
    expect(closes).toEqual([png(2), png(3)]);
    expect(cache.peek(png(2))).toEqual({ status: "loading" }); // decoded again on request
  });
});
