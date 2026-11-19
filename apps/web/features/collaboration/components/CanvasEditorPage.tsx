"use client";

import type { Role } from "@repo/common";
import { useEffect, useState } from "react";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/shared/api/api";
import { api } from "@/shared/api/api-client";
import styles from "@/shared/ui/AuthForm.module.css";
import { useSession } from "@/features/auth";
import { Button } from "@/shared/ui/Button";
import { CanvasProblem } from "./CanvasProblem";
import { CanvasSession } from "./CanvasSession";

type PageState =
  | { status: "loading" }
  | { status: "ready"; title: string; role: Role }
  | { status: "not_found" }
  | { status: "error"; message: string };

/**
 * /canvas/<id>: GET /canvases/:id for the title (404 and 401 before connecting), then the
 * live editor. The scene itself comes from the WS room, never from this response.
 */
export function CanvasEditorPage({ canvasId }: { canvasId: string }) {
  const { rejectSession } = useSession();
  const [state, setState] = useState<PageState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    api.getCanvas(canvasId).then(
      ({ canvas, role }) => {
        if (current) setState({ status: "ready", title: canvas.title, role });
      },
      (error: unknown) => {
        if (!current) return;
        if (error instanceof ApiError && error.status === 401) rejectSession();
        else if (error instanceof ApiError && error.status === 404) {
          setState({ status: "not_found" });
        } else {
          const message = error instanceof ApiError ? error.message : NETWORK_ERROR_MESSAGE;
          setState({ status: "error", message });
        }
      },
    );
    return () => {
      current = false;
    };
  }, [canvasId, rejectSession, attempt]);

  if (state.status === "not_found") {
    return (
      <CanvasProblem
        title="Canvas not found"
        text="It may have been deleted, or it was never shared with you."
      />
    );
  }
  if (state.status === "error") {
    return (
      <main className={styles.page}>
        <div className={styles.card} role="alert">
          <p>{state.message}</p>
          <Button
            variant="primary"
            onClick={() => {
              setState({ status: "loading" });
              setAttempt((n) => n + 1);
            }}
          >
            Retry
          </Button>
        </div>
      </main>
    );
  }
  if (state.status === "loading") {
    return (
      <main className={styles.page}>
        <p role="status">Loading canvas…</p>
      </main>
    );
  }
  return <CanvasSession canvasId={canvasId} title={state.title} role={state.role} />;
}
