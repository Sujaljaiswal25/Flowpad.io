"use client";

import type { CanvasSummary } from "@repo/common";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/shared/api/api";
import { api } from "@/shared/api/api-client";
import { useSession } from "@/features/auth";

export type CanvasListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; canvases: CanvasSummary[] };

const UNEXPECTED_MESSAGE = "Something went wrong. Please try again.";

const isUnauthenticated = (error: unknown) => error instanceof ApiError && error.status === 401;

const errorMessage = (error: unknown) =>
  error instanceof ApiError ? error.message : UNEXPECTED_MESSAGE;

/**
 * The dashboard's canvas list and actions. Refetches on mount, on pageshow and when the tab
 * regains focus. A 401 from any call goes to the session's sign-in redirect (loop guarded).
 * Rename is optimistic with rollback; delete and leave wait for the server.
 */
export function useCanvases() {
  const router = useRouter();
  const { rejectSession, user } = useSession();
  const userId = user?.id ?? null;
  const [list, setList] = useState<CanvasListState>({ status: "loading" });
  /** Last create or rename failure, shown above the grid. */
  const [message, setMessage] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const loadSeq = useRef(0);
  const loading = useRef(false);
  /** Optimistic titles still waiting for the server, kept over refetched data. */
  const pendingTitles = useRef(new Map<string, string>());

  const updateCanvases = useCallback(
    (update: (canvases: CanvasSummary[]) => CanvasSummary[]) =>
      setList((current) =>
        current.status === "ready" ? { ...current, canvases: update(current.canvases) } : current,
      ),
    [],
  );

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    loading.current = true;
    try {
      const { canvases } = await api.listCanvases();
      if (seq !== loadSeq.current) return;
      const withPending = canvases.map((c) => {
        const title = pendingTitles.current.get(c.id);
        return title === undefined ? c : { ...c, title };
      });
      setList({ status: "ready", canvases: withPending });
    } catch (error) {
      if (seq !== loadSeq.current) return;
      if (isUnauthenticated(error)) {
        rejectSession();
        return;
      }
      // A failed background refetch keeps the list that is already on screen.
      setList((current) =>
        current.status === "ready" ? current : { status: "error", message: errorMessage(error) },
      );
    } finally {
      if (seq === loadSeq.current) loading.current = false;
    }
  }, [rejectSession]);

  useEffect(() => {
    void load();
    const refresh = () => {
      if (!loading.current) void load();
    };
    const onPageShow = () => {
      // Back from /canvas/<id> after "New canvas": the button must work again.
      creatingRef.current = false;
      setCreating(false);
      refresh();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load]);

  const retry = useCallback(() => {
    setList({ status: "loading" });
    void load();
  }, [load]);

  const create = useCallback(async () => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    setMessage(null);
    try {
      const { canvas } = await api.createCanvas({});
      // Stays disabled while the page changes.
      router.push(`/canvas/${canvas.id}`);
    } catch (error) {
      creatingRef.current = false;
      setCreating(false);
      if (isUnauthenticated(error)) rejectSession();
      else setMessage(`Couldn't create a canvas. ${errorMessage(error)}`);
    }
  }, [router, rejectSession]);

  const rename = useCallback(
    async (id: string, previousTitle: string, title: string) => {
      const setTitle = (next: Partial<CanvasSummary>) =>
        updateCanvases((canvases) => canvases.map((c) => (c.id === id ? { ...c, ...next } : c)));
      // Only the latest rename of a card may settle it.
      const isLatest = () => pendingTitles.current.get(id) === title;
      pendingTitles.current.set(id, title);
      setTitle({ title });
      setMessage(null);
      try {
        const { canvas } = await api.renameCanvas(id, { title });
        if (!isLatest()) return;
        pendingTitles.current.delete(id);
        setTitle({ title: canvas.title, updatedAt: canvas.updatedAt });
      } catch (error) {
        if (isLatest()) {
          pendingTitles.current.delete(id);
          setTitle({ title: previousTitle });
        }
        if (isUnauthenticated(error)) rejectSession();
        else setMessage(`Couldn't rename "${previousTitle}". ${errorMessage(error)}`);
      }
    },
    [updateCanvases, rejectSession],
  );

  /** Resolves to an error message, or null once the canvas is gone. */
  const remove = useCallback(
    async (id: string): Promise<string | null> => {
      try {
        await api.deleteCanvas(id);
      } catch (error) {
        if (isUnauthenticated(error)) {
          rejectSession();
          return null;
        }
        // 404: already deleted, or no longer shared with me. Either way it leaves the list.
        if (!(error instanceof ApiError && error.status === 404)) {
          return `Couldn't delete the canvas. ${errorMessage(error)}`;
        }
      }
      pendingTitles.current.delete(id);
      updateCanvases((canvases) => canvases.filter((c) => c.id !== id));
      return null;
    },
    [updateCanvases, rejectSession],
  );

  /**
   * Leave a canvas shared with me (removes my own membership). Resolves to an error
   * message, or null once it left the list (a 404: already gone or no longer shared).
   */
  const leave = useCallback(
    async (id: string): Promise<string | null> => {
      if (!userId) return null;
      try {
        await api.removeMember(id, userId);
      } catch (error) {
        if (isUnauthenticated(error)) {
          rejectSession();
          return null;
        }
        if (!(error instanceof ApiError && error.status === 404)) {
          return `Couldn't leave the canvas. ${errorMessage(error)}`;
        }
      }
      pendingTitles.current.delete(id);
      updateCanvases((canvases) => canvases.filter((c) => c.id !== id));
      return null;
    },
    [userId, updateCanvases, rejectSession],
  );

  const dismissMessage = useCallback(() => setMessage(null), []);

  return { list, message, dismissMessage, creating, create, retry, rename, remove, leave };
}
