"use client";

import { useEffect } from "react";
import { ApiError } from "../../lib/api";
import { api } from "../../lib/api-client";
import { isModalOpen } from "../../lib/canvas/shortcuts";
import { useEditorStoreApi } from "../../lib/store/editor-store-context";
import type { WsAdapter } from "../../lib/sync/ws-adapter";
import { isEditorIdle } from "../../lib/thumbnail/editor-idle";
import { makeThumbnailDataUrl } from "../../lib/thumbnail/make-thumbnail";
import { sceneSignature } from "../../lib/thumbnail/signature";
import { createThumbnailScheduler } from "../../lib/thumbnail/thumbnail-scheduler";

/** A thumbnail that took longer than this means a large scene: wait longer next time. */
const SLOW_THUMBNAIL_MS = 200;
const SLOW_SCENE_IDLE_MS = 30_000;
/** requestIdleCallback waits at most this long. */
const IDLE_CALLBACK_TIMEOUT_MS = 2000;

const whenIdle = () =>
  new Promise<void>((resolve) => {
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(() => resolve(), { timeout: IDLE_CALLBACK_TIMEOUT_MS });
    } else setTimeout(resolve, 0);
  });

/**
 * Dashboard thumbnails for a signed-in canvas (task 3.7). Driven by the store's local commit
 * counter (never by remote updates), owners and editors only, and only while the editor is
 * idle, the tab visible and the connection up. Renders nothing; failures are silent.
 */
export function ThumbnailUploader({ canvasId, adapter }: { canvasId: string; adapter: WsAdapter }) {
  const store = useEditorStoreApi();

  useEffect(() => {
    /** What the server shows now, as far as this page knows (null: unknown). */
    let lastSignature: string | null = null;

    // A signed-in canvas always has a role once loaded; null means not loaded yet.
    const canEdit = () => store.getState().role !== null && store.getState().canEdit;
    const canRun = () =>
      canEdit() &&
      document.visibilityState === "visible" &&
      adapter.status !== "offline" &&
      isEditorIdle(store.getState()) &&
      !isModalOpen();

    const scheduler = createThumbnailScheduler({
      canRun,
      run: async () => {
        await whenIdle();
        if (!canRun()) return "skipped";
        const { elements } = store.getState();
        // The exact check, only now: the commit counter only says "something changed".
        const signature = sceneSignature(elements);
        if (signature === lastSignature) return "skipped";
        const started = performance.now();
        // An empty scene clears the thumbnail.
        const dataUrl = signature === "" ? null : await makeThumbnailDataUrl(elements);
        if (performance.now() - started > SLOW_THUMBNAIL_MS) {
          scheduler.setIdleDelay(SLOW_SCENE_IDLE_MS);
        }
        if (signature !== "" && dataUrl === null) return "skipped";
        if (!canEdit()) return "skipped"; // Downgraded while the image was made.
        try {
          await api.putThumbnail(canvasId, { dataUrl });
        } catch (error) {
          // No permission or no canvas any more: stop. Anything else: silently skip.
          if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
            return "stop";
          }
          return "skipped";
        }
        lastSignature = signature;
        return "done";
      },
    });

    const unsubscribe = store.subscribe((state, previous) => {
      if (state.localCommits !== previous.localCommits) scheduler.noteLocalCommit();
      // Downgraded to viewer: nothing pending is uploaded (an upgrade resumes on the next
      // local commit).
      if (previous.canEdit && !state.canEdit) scheduler.cancelPending();
    });
    return () => {
      unsubscribe();
      scheduler.dispose();
    };
  }, [store, adapter, canvasId]);

  return null;
}
