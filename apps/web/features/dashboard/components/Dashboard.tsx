"use client";

import type { CanvasSummary } from "@repo/common";
import { useRef, useState } from "react";
import { NETWORK_ERROR_MESSAGE } from "@/shared/api/api";
import { useSession } from "@/features/auth";
import { CanvasCard } from "./CanvasCard";
import styles from "./Dashboard.module.css";
import { DeleteCanvasDialog } from "./DeleteCanvasDialog";
import { useCanvases } from "../hooks/use-canvases";
import { useNow } from "../hooks/use-now";

/** The signed-in home: list, create, rename and delete canvases. Rendered inside SessionGate. */
export function Dashboard() {
  const { user, signOut } = useSession();
  const { list, message, dismissMessage, creating, create, retry, rename, remove } = useCanvases();
  const now = useNow();
  const [deleting, setDeleting] = useState<CanvasSummary | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const newCanvasRef = useRef<HTMLButtonElement>(null);
  const deleteOpener = useRef<HTMLElement | null>(null);

  const openDelete = (canvas: CanvasSummary) => {
    deleteOpener.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDeleting(canvas);
  };

  const closeDelete = () => {
    setDeleting(null);
    deleteOpener.current?.focus();
  };

  const onSignOut = async () => {
    setSigningOut(true);
    setSignOutError(false);
    if (!(await signOut())) {
      setSigningOut(false);
      setSignOutError(true);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return null;
    const failure = await remove(deleting.id);
    if (!failure) {
      setDeleting(null);
      // The card and its options button are gone.
      newCanvasRef.current?.focus();
    }
    return failure;
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <span className={styles.brand}>Excalidraw Clone</span>
        <div className={styles.account}>
          <span>{user?.name}</span>
          <button type="button" className={styles.button} onClick={onSignOut} disabled={signingOut}>
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.toolbar}>
          <h1>Your canvases</h1>
          <button
            ref={newCanvasRef}
            type="button"
            className={styles.primary}
            onClick={create}
            disabled={creating}
          >
            {creating ? "Creating…" : "New canvas"}
          </button>
        </div>

        {(message || signOutError) && (
          <div className={styles.alert} role="alert">
            <p>{signOutError ? NETWORK_ERROR_MESSAGE : message}</p>
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                dismissMessage();
                setSignOutError(false);
              }}
            >
              Dismiss
            </button>
          </div>
        )}

        {list.status === "loading" && (
          <p className={styles.state} role="status">
            Loading your canvases…
          </p>
        )}

        {list.status === "error" && (
          <div className={styles.state} role="alert">
            <p>Couldn&apos;t load your canvases. {list.message}</p>
            <button type="button" className={styles.primary} onClick={retry}>
              Retry
            </button>
          </div>
        )}

        {list.status === "ready" && list.canvases.length === 0 && (
          <div className={styles.state}>
            <h2>No canvases yet</h2>
            <p>Create one with New canvas to start drawing.</p>
          </div>
        )}

        {list.status === "ready" && list.canvases.length > 0 && (
          <ul className={styles.grid}>
            {list.canvases.map((canvas) => (
              <li key={canvas.id}>
                <CanvasCard
                  canvas={canvas}
                  now={now}
                  onRename={(id, previousTitle, title) => void rename(id, previousTitle, title)}
                  onDelete={openDelete}
                />
              </li>
            ))}
          </ul>
        )}
      </main>

      {deleting && (
        <DeleteCanvasDialog
          title={deleting.title}
          onClose={closeDelete}
          onConfirm={confirmDelete}
        />
      )}
    </div>
  );
}
