"use client";

import { CANVAS_TITLE_MAX, type CanvasSummary, type Role } from "@repo/common";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent } from "react";
import { formatEdited } from "../../lib/dashboard/relative-time";
import { createRenameSession, type RenameEvent } from "../../lib/dashboard/rename";
import styles from "./Dashboard.module.css";

/** The card's thumbnail box (16:10); the image is fitted inside it. */
const THUMBNAIL_WIDTH = 320;
const THUMBNAIL_HEIGHT = 200;

const ROLE_LABELS: Record<Role, string> = { OWNER: "Owner", EDITOR: "Editor", VIEWER: "Viewer" };

interface CanvasCardProps {
  canvas: CanvasSummary;
  now: number;
  onRename(id: string, previousTitle: string, title: string): void;
  onDelete(canvas: CanvasSummary): void;
}

/**
 * One dashboard card. The title is a real link (middle-click and Ctrl+click work) that
 * covers the card; rename and delete sit in a separate options control (owners only; the
 * server checks the role again).
 */
export function CanvasCard({ canvas, now, onRename, onDelete }: CanvasCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const session = useRef<ReturnType<typeof createRenameSession> | null>(null);
  const optionsRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const isOwner = canvas.role === "OWNER";

  const startRename = () => {
    setMenuOpen(false);
    setDraft(canvas.title);
    session.current = createRenameSession(canvas.title);
    setEditing(true);
  };

  const finishRename = (event: RenameEvent) => {
    const decision = session.current?.finish(event, draft);
    if (!decision || decision.kind === "ignore") return;
    setEditing(false);
    if (decision.kind === "save") onRename(canvas.id, canvas.title, decision.title);
    // Enter and Escape keep the keyboard user on this card; a blur went somewhere on purpose.
    if (event !== "blur") optionsRef.current?.focus();
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finishRename("enter");
    } else if (event.key === "Escape") {
      event.preventDefault();
      finishRename("escape");
    }
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || !menuOpen) return;
    event.preventDefault();
    setMenuOpen(false);
    optionsRef.current?.focus();
  };

  const onMenuBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
  };

  return (
    <article className={styles.card}>
      {canvas.thumbnail ? (
        // A PNG or JPEG data URL (checked by the server); next/image cannot optimize those.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={`${styles.thumbnail} ${styles.thumbnailImage}`}
          src={canvas.thumbnail}
          alt=""
          width={THUMBNAIL_WIDTH}
          height={THUMBNAIL_HEIGHT}
          loading="lazy"
          decoding="async"
        />
      ) : (
        <div className={styles.thumbnail} aria-hidden="true" />
      )}
      <div className={styles.cardBody}>
        {editing ? (
          <input
            className={styles.titleInput}
            aria-label="Canvas title"
            value={draft}
            maxLength={CANVAS_TITLE_MAX}
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onInputKeyDown}
            onBlur={() => finishRename("blur")}
          />
        ) : (
          <h2 className={styles.cardTitle}>
            <Link href={`/canvas/${canvas.id}`} className={styles.cardLink}>
              {canvas.title}
            </Link>
          </h2>
        )}
        <div className={styles.cardMeta}>
          <span>{formatEdited(canvas.updatedAt, now)}</span>
          <span className={styles.badge} data-role={canvas.role}>
            {ROLE_LABELS[canvas.role]}
          </span>
        </div>
      </div>
      {isOwner && !editing && (
        <div className={styles.options} onKeyDown={onMenuKeyDown} onBlur={onMenuBlur}>
          <button
            ref={optionsRef}
            type="button"
            className={styles.optionsButton}
            aria-label={`Options for ${canvas.title}`}
            aria-expanded={menuOpen}
            aria-controls={menuId}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span aria-hidden="true">⋯</span>
          </button>
          {menuOpen && (
            <div id={menuId} className={styles.menu}>
              <button type="button" className={styles.menuItem} onClick={startRename}>
                Rename
              </button>
              <button
                type="button"
                className={`${styles.menuItem} ${styles.danger}`}
                onClick={() => {
                  setMenuOpen(false);
                  // The dialog returns focus to the opener: the options button, not this item.
                  optionsRef.current?.focus();
                  onDelete(canvas);
                }}
              >
                Delete
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
