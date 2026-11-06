import { checkImageDataUri } from "@repo/common";

// Decoded images for the scene layer and exports (LLD 8.8): culled nodes are destroyed and
// recreated, so decoded bitmaps live here, keyed by src, never in component state. Only a
// src that passes checkImageDataUri is decoded (a remote element can never make us fetch).

export type ImageEntry =
  | { status: "loading" }
  | { status: "ready"; image: CanvasImageSource & { close?(): void } }
  | { status: "error" };

export type ImageDecoder = (src: string) => Promise<CanvasImageSource & { close?(): void }>;

/** Entries kept when nothing subscribes to them (an undo may bring an image back). */
export const MAX_IDLE_IMAGES = 40;

const LOADING: ImageEntry = { status: "loading" };
const ERROR: ImageEntry = { status: "error" };

interface Slot {
  entry: ImageEntry;
  promise: Promise<ImageEntry>;
  listeners: Set<() => void>;
}

/** Decodes a checked data URI: base64 to a Blob, then createImageBitmap (first GIF frame). */
export async function decodeDataUri(src: string): Promise<ImageBitmap> {
  const comma = src.indexOf(",");
  const binary = atob(src.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const type = src.slice("data:".length, src.indexOf(";"));
  return createImageBitmap(new Blob([bytes], { type }), { imageOrientation: "from-image" });
}

export class ImageCache {
  private readonly slots = new Map<string, Slot>();

  constructor(
    private readonly decode: ImageDecoder = decodeDataUri,
    private readonly maxIdle = MAX_IDLE_IMAGES,
  ) {}

  /** The current entry (loading if never requested). Stable until the status changes. */
  peek(src: string): ImageEntry {
    return this.slots.get(src)?.entry ?? LOADING;
  }

  isReady(src: string | undefined): boolean {
    return src !== undefined && this.peek(src).status === "ready";
  }

  /** Starts decoding (once per src) and resolves with the final entry. */
  request(src: string): Promise<ImageEntry> {
    const existing = this.slots.get(src);
    if (existing) {
      // Most recently used last, so eviction takes the oldest.
      this.slots.delete(src);
      this.slots.set(src, existing);
      return existing.promise;
    }
    const slot: Slot = { entry: LOADING, promise: Promise.resolve(LOADING), listeners: new Set() };
    slot.promise = this.load(src).then((entry) => {
      slot.entry = entry;
      for (const listener of [...slot.listeners]) listener();
      return entry;
    });
    this.slots.set(src, slot);
    this.evict();
    return slot.promise;
  }

  /** For useSyncExternalStore: requests the image and calls `listener` when it settles. */
  subscribe(src: string, listener: () => void): () => void {
    void this.request(src);
    const slot = this.slots.get(src);
    slot?.listeners.add(listener);
    return () => {
      slot?.listeners.delete(listener);
    };
  }

  /** Waits until every src is decoded or failed (PNG export). Never rejects. */
  async ensureDecoded(srcs: Iterable<string>): Promise<void> {
    await Promise.all([...new Set(srcs)].map((src) => this.request(src)));
  }

  private async load(src: string): Promise<ImageEntry> {
    if (!checkImageDataUri(src).ok) return ERROR;
    try {
      return { status: "ready", image: await this.decode(src) };
    } catch {
      return ERROR;
    }
  }

  /** Drops the oldest settled entries nobody subscribes to, beyond maxIdle. */
  private evict(): void {
    let excess = this.slots.size - this.maxIdle;
    for (const [src, slot] of this.slots) {
      if (excess <= 0) return;
      if (slot.listeners.size > 0 || slot.entry.status === "loading") continue;
      if (slot.entry.status === "ready") slot.entry.image.close?.();
      this.slots.delete(src);
      excess--;
    }
  }
}

/** The app's one cache (scene layer and exports share it). */
export const imageCache = new ImageCache();
