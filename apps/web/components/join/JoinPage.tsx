"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/api-client";
import { JOIN_PATH } from "../../lib/auth/route-rules";
import { joinFailure } from "../../lib/share/share-links";
import styles from "../auth/AuthForm.module.css";
import { useSession } from "../auth/SessionProvider";
import { CanvasProblem } from "../canvas/CanvasProblem";

type JoinState =
  { status: "joining" } | { status: "invalid" } | { status: "error"; message: string };

/**
 * /join/<token> (task 4.3, CLAUDE.md rule 19). Before any network call the token leaves
 * the address bar (history.replaceState to /join) and stays only in memory (never
 * localStorage or sessionStorage). On success router.replace swaps the same history entry
 * for the canvas, so Back never lands on a page that retries the token.
 */
export function JoinPage({ token }: { token: string }) {
  const router = useRouter();
  const { rejectSession } = useSession();
  const tokenRef = useRef(token);
  const started = useRef(false);
  const [state, setState] = useState<JoinState>({ status: "joining" });

  const join = useCallback(async () => {
    setState({ status: "joining" });
    try {
      const { canvasId } = await api.joinShare(tokenRef.current);
      router.replace(`/canvas/${encodeURIComponent(canvasId)}`);
    } catch (error) {
      const failure = joinFailure(error);
      if (failure.kind === "invalid") setState({ status: "invalid" });
      else if (failure.kind === "retry") setState({ status: "error", message: failure.message });
      else {
        // The session expired meanwhile: sign in again and come back to this link. The
        // sign-in redirect reads the URL, so the token goes back for that one replace.
        window.history.replaceState(null, "", `${JOIN_PATH}/${tokenRef.current}`);
        rejectSession();
      }
    }
  }, [router, rejectSession]);

  useEffect(() => {
    // Once per page, also under StrictMode's double effect.
    if (started.current) return;
    started.current = true;
    window.history.replaceState(null, "", JOIN_PATH);
    void join();
  }, [join]);

  if (state.status === "invalid") {
    return (
      <CanvasProblem
        title="This link doesn't work"
        text="The invite link is invalid, was turned off, or has expired. Ask the owner for a new one."
      />
    );
  }
  if (state.status === "error") {
    return (
      <main className={styles.page}>
        <div className={styles.card} role="alert">
          <p>{state.message}</p>
          <button type="button" className={styles.primary} onClick={() => void join()}>
            Retry
          </button>
        </div>
      </main>
    );
  }
  return (
    <main className={styles.page}>
      <p role="status">Joining canvas…</p>
    </main>
  );
}
