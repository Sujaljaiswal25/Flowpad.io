import { canvasElementSchema } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { z } from "zod";
import type { SyncAdapter, SyncStatus } from "@/shared/sync/sync-adapter";

// Guest mode: the scene lives in localStorage only (the one allowed use of localStorage).

export const GUEST_SCENE_KEY = "excalclone:guest-scene";
export const AUTOSAVE_DELAY_MS = 500;

const storedSceneSchema = z.object({ version: z.literal(1), elements: z.array(z.unknown()) });

/** The DOMException names of a full storage (the second one is older Firefox). */
const QUOTA_ERRORS = new Set(["QuotaExceededError", "NS_ERROR_DOM_QUOTA_REACHED"]);

const isQuotaError = (error: unknown) =>
  error instanceof DOMException && QUOTA_ERRORS.has(error.name);

type SceneStorage = Pick<Storage, "getItem" | "setItem">;
type LifecycleDocument = EventTarget & { readonly visibilityState: DocumentVisibilityState };

export interface LocalAdapterOptions {
  storage?: SceneStorage;
  window?: EventTarget;
  document?: LifecycleDocument;
}

export class LocalAdapter implements SyncAdapter {
  private readonly storage: SceneStorage;
  private readonly window: EventTarget;
  private readonly document: LifecycleDocument;
  // Live elements only. Tombstones are dropped: a guest scene never syncs.
  private readonly scene = new Map<string, CanvasElement>();
  private readonly statusListeners = new Set<(status: SyncStatus) => void>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private currentStatus: SyncStatus = "saved";
  private readonly storageFullListeners = new Set<() => void>();
  /** Listeners were told the storage is full; reset by the next successful save. */
  private storageFullReported = false;

  constructor(options: LocalAdapterOptions = {}) {
    this.storage = options.storage ?? window.localStorage;
    this.window = options.window ?? window;
    this.document = options.document ?? document;
  }

  get status(): SyncStatus {
    return this.currentStatus;
  }

  async load(): Promise<CanvasElement[]> {
    this.window.addEventListener("pagehide", this.flush);
    this.document.addEventListener("visibilitychange", this.onVisibilityChange);

    for (const element of this.readStoredScene()) {
      if (!this.scene.has(element.id)) this.scene.set(element.id, element);
    }
    return [...this.scene.values()];
  }

  sendElements(elements: CanvasElement[]): void {
    for (const element of elements) {
      if (element.isDeleted) this.scene.delete(element.id);
      else this.scene.set(element.id, element);
    }
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(this.flush, AUTOSAVE_DELAY_MS);
    this.setStatus("saving");
  }

  /** Guests have no room: there is no one to show a cursor to. */
  sendCursor(): void {}

  subscribeStatus(listener: (status: SyncStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  subscribeStorageFull(listener: () => void): () => void {
    this.storageFullListeners.add(listener);
    return () => this.storageFullListeners.delete(listener);
  }

  dispose(): void {
    this.flush();
    this.window.removeEventListener("pagehide", this.flush);
    this.document.removeEventListener("visibilitychange", this.onVisibilityChange);
  }

  private readonly onVisibilityChange = (): void => {
    if (this.document.visibilityState === "hidden") this.flush();
  };

  /** Saves now if a save is pending. */
  private readonly flush = (): void => {
    if (this.saveTimer === undefined) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    try {
      const scene = { version: 1, elements: [...this.scene.values()] };
      this.storage.setItem(GUEST_SCENE_KEY, JSON.stringify(scene));
      this.storageFullReported = false;
      this.setStatus("saved");
    } catch (error) {
      console.warn("Could not save the guest scene to localStorage.", error);
      this.setStatus("offline");
      if (isQuotaError(error)) this.reportStorageFull();
    }
  };

  private reportStorageFull(): void {
    if (this.storageFullReported) return;
    this.storageFullReported = true;
    for (const listener of this.storageFullListeners) listener();
  }

  private readStoredScene(): CanvasElement[] {
    let raw: string | null;
    try {
      raw = this.storage.getItem(GUEST_SCENE_KEY);
    } catch (error) {
      console.warn("Could not read the guest scene from localStorage.", error);
      return [];
    }
    if (raw === null) return [];

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      console.warn("Ignoring the stored guest scene: it is not valid JSON.");
      return [];
    }
    const scene = storedSceneSchema.safeParse(parsed);
    if (!scene.success) {
      console.warn("Ignoring the stored guest scene: unknown format.");
      return [];
    }

    // Validate each element on its own so one bad element does not drop the whole scene.
    const elements: CanvasElement[] = [];
    for (const candidate of scene.data.elements) {
      const element = canvasElementSchema.safeParse(candidate);
      if (element.success && !element.data.isDeleted) elements.push(element.data);
    }
    const dropped = scene.data.elements.length - elements.length;
    if (dropped > 0) console.warn(`Ignored ${dropped} invalid or deleted stored element(s).`);
    return elements;
  }

  private setStatus(status: SyncStatus): void {
    if (status === this.currentStatus) return;
    this.currentStatus = status;
    for (const listener of this.statusListeners) listener(status);
  }
}
