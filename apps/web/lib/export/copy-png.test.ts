import { createElement } from "@repo/common";
import { describe, expect, it, vi } from "vitest";
import {
  COPY_MAX_SCALE,
  clipboardSupport,
  copyErrorMessage,
  copyPng,
  copiedMessage,
  copyScale,
} from "./copy-png";
import type { ClipboardEnv, CopyStore } from "./copy-png";
import type { PngOptions, PngResult } from "./png";

const options: PngOptions = { scale: 3, background: true, padding: 16, selectionOnly: false };
const png = new Blob(["png"], { type: "image/png" });

/** A ClipboardItem stand-in that keeps what it was given. */
class FakeItem {
  constructor(public readonly data: Record<string, Blob | Promise<Blob>>) {}
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function setup(write: (items: FakeItem[]) => Promise<void>, render?: () => Promise<PngResult>) {
  const calls: string[] = [];
  const element = createElement({ type: "rectangle" });
  const store: CopyStore = {
    getState: () => ({
      elements: new Map([[element.id, element]]),
      selectedIds: new Set<string>(),
      endTextEdit: () => calls.push("endTextEdit"),
    }),
  };
  const result = deferred<PngResult>();
  const renderPng = vi.fn((_scene: unknown, used: PngOptions) => {
    calls.push(`render ${used.scale}x`);
    return render ? render() : result.promise;
  });
  const env: ClipboardEnv = {
    isSecureContext: true,
    clipboard: {
      write: (items) => {
        calls.push("write");
        return write(items as unknown as FakeItem[]);
      },
    },
    ClipboardItem: FakeItem as unknown as ClipboardEnv["ClipboardItem"],
  };
  return { calls, store, env, renderPng, result };
}

describe("copyScale", () => {
  it("caps the scale at 2x and says when it lowered it", () => {
    expect(COPY_MAX_SCALE).toBe(2);
    expect(copyScale(1)).toEqual({ scale: 1, capped: false });
    expect(copyScale(2)).toEqual({ scale: 2, capped: false });
    expect(copyScale(3)).toEqual({ scale: 2, capped: true });
  });
});

describe("copiedMessage", () => {
  it("confirms, and says when the scale was capped or lowered", () => {
    expect(copiedMessage(2, 2)).toBe("Copied to clipboard");
    expect(copiedMessage(1, 1)).toBe("Copied to clipboard");
    expect(copiedMessage(3, 2)).toBe("Copied at 2× (copies are at most 2×)");
    expect(copiedMessage(2, 1)).toBe("Copied at 1× (a larger copy would be too big)");
    expect(copiedMessage(3, 1)).toBe("Copied at 1× (a larger copy would be too big)");
  });
});

describe("clipboardSupport", () => {
  const ok: ClipboardEnv = {
    isSecureContext: true,
    clipboard: { write: async () => {} },
    ClipboardItem: FakeItem as unknown as ClipboardEnv["ClipboardItem"],
  };

  it("needs a secure context, clipboard.write and ClipboardItem", () => {
    expect(clipboardSupport(ok)).toBe("ok");
    expect(clipboardSupport({ ...ok, isSecureContext: false })).toBe("insecure");
    expect(clipboardSupport({ ...ok, clipboard: undefined })).toBe("unsupported");
    expect(clipboardSupport({ ...ok, ClipboardItem: undefined })).toBe("unsupported");
  });

  it("uses ClipboardItem.supports when the browser has it", () => {
    const withSupports = (answer: boolean) =>
      Object.assign(class extends FakeItem {}, { supports: () => answer });
    expect(clipboardSupport({ ...ok, ClipboardItem: withSupports(true) as never })).toBe("ok");
    expect(clipboardSupport({ ...ok, ClipboardItem: withSupports(false) as never })).toBe(
      "unsupported",
    );
  });
});

describe("copyErrorMessage", () => {
  it("is friendly and always suggests the download", () => {
    const blocked = copyErrorMessage(new DOMException("denied", "NotAllowedError"));
    expect(blocked).toMatch(/blocked/i);
    for (const reason of ["insecure", "unsupported"] as const) {
      expect(copyErrorMessage(reason)).toMatch(/download/i);
    }
    expect(blocked).toMatch(/download/i);
    expect(copyErrorMessage(new Error("boom"))).toMatch(/download/i);
    expect(copyErrorMessage(new Error("boom"))).not.toContain("boom");
  });
});

describe("copyPng", () => {
  it("saves text, starts the export and calls write() synchronously, in that order", async () => {
    const { calls, store, env, renderPng, result } = setup(async (items) => {
      await items[0]?.data["image/png"];
    });
    const copying = copyPng(store, options, renderPng, env);
    // Nothing awaited yet: all three already happened, before the PNG exists.
    expect(calls).toEqual(["endTextEdit", "render 2x", "write"]);
    result.resolve({ blob: png, scale: 2 });
    await expect(copying).resolves.toEqual({ ok: true, scale: 2, lowered: true });
  });

  it("gives ClipboardItem a promise of the blob (Safari keeps the user gesture)", async () => {
    let given: unknown;
    const { store, env, renderPng, result } = setup(async (items) => {
      given = items[0]?.data["image/png"];
    });
    const copying = copyPng(store, { ...options, scale: 1 }, renderPng, env);
    expect(given).toBeInstanceOf(Promise);
    result.resolve({ blob: png, scale: 1 });
    await expect(given).resolves.toBe(png);
    await expect(copying).resolves.toEqual({ ok: true, scale: 1, lowered: false });
  });

  it("retries once with the blob itself when a promise is not accepted (TypeError)", async () => {
    const seen: unknown[] = [];
    const { calls, store, env, renderPng, result } = setup(async (items) => {
      const value = items[0]?.data["image/png"];
      seen.push(value);
      if (value instanceof Promise) throw new TypeError("promises not supported");
    });
    const copying = copyPng(store, { ...options, scale: 2 }, renderPng, env);
    result.resolve({ blob: png, scale: 2 });
    await expect(copying).resolves.toMatchObject({ ok: true });
    expect(calls.filter((c) => c === "write")).toHaveLength(2);
    expect(calls.filter((c) => c.startsWith("render"))).toHaveLength(1); // rendered once
    expect(seen[1]).toBe(png);
  });

  it("also retries when write() throws the TypeError synchronously", async () => {
    let first = true;
    const { store, env, renderPng, result } = setup((items) => {
      if (first) {
        first = false;
        throw new TypeError("sync");
      }
      expect(items[0]?.data["image/png"]).toBe(png);
      return Promise.resolve();
    });
    const copying = copyPng(store, options, renderPng, env);
    result.resolve({ blob: png, scale: 2 });
    await expect(copying).resolves.toMatchObject({ ok: true });
  });

  it("does not retry other errors, and reports them friendly", async () => {
    const { calls, store, env, renderPng, result } = setup(async () => {
      throw new DOMException("denied", "NotAllowedError");
    });
    const copying = copyPng(store, options, renderPng, env);
    result.resolve({ blob: png, scale: 2 });
    const outcome = await copying;
    expect(outcome).toEqual({ error: expect.stringMatching(/blocked/i) });
    expect(calls.filter((c) => c === "write")).toHaveLength(1);
  });

  it("reports the export's own error (too large) instead of the clipboard's", async () => {
    const { store, env, renderPng } = setup(
      async (items) => {
        await items[0]?.data["image/png"]; // the browser sees the rejected promise
      },
      async () => ({ error: "The image would be too large (20,000 × 10 px)." }),
    );
    await expect(copyPng(store, options, renderPng, env)).resolves.toEqual({
      error: "The image would be too large (20,000 × 10 px).",
    });
  });

  it("without support it renders nothing and writes nothing", async () => {
    const { calls, store, env, renderPng } = setup(async () => {});
    const outcome = await copyPng(store, options, renderPng, { ...env, isSecureContext: false });
    expect(outcome).toEqual({ error: copyErrorMessage("insecure") });
    expect(calls).toEqual([]);
  });
});
