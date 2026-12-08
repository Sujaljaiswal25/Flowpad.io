"use client";

import { CANVAS_TITLE_MAX, type CanvasSummary, type Role } from "@repo/common";
import { DoorOpen, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { Badge } from "@/shared/ui/Badge";
import { Menu, type MenuEntry } from "@/shared/ui/Menu";
import { cx } from "@/shared/ui/lib/overlay";
import type { DashboardView } from "../lib/view-cookie";
import { formatEdited } from "../lib/relative-time";
import { createRenameSession, type RenameEvent } from "../lib/rename";
import styles from "./CanvasCard.module.css";

/** The thumbnail box keeps the uploaded thumbnail's 320 x 200 (16:10) ratio. */
const THUMBNAIL_WIDTH = 320;
const THUMBNAIL_HEIGHT = 200;

const ROLE_LABELS: Record<Role, string> = { OWNER: "Owner", EDITOR: "Editor", VIEWER: "Viewer" };

interface CanvasCardProps {
  canvas: CanvasSummary;
  now: number;
  layout: DashboardView;
  /** The title link, so the dashboard can move focus here after a removal. */
  linkRef(element: HTMLAnchorElement | null): void;
  onRename(id: string, previousTitle: string, title: string): void;
  onDelete(canvas: CanvasSummary): void;
  onLeave(canvas: CanvasSummary): void;
}

/**
 * One canvas as a grid card or a list row. The title is a real link stretched over the
 * whole card (middle-click and Ctrl+click work); the options menu sits above it, outside
 * the link, so pressing it (mouse, Enter or Space) only opens the menu. Owners get Rename
 * and Delete, others Leave canvas; the server checks the role again.
 */
export function CanvasCard({
  canvas,
  now,
  layout,
  linkRef,
  onRename,
  onDelete,
  onLeave,
}: CanvasCardProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const session = useRef<ReturnType<typeof createRenameSession> | null>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const isOwner = canvas.role === "OWNER";

  const focusOptions = () =>
    optionsRef.current?.querySelector<HTMLButtonElement>("button[aria-haspopup]")?.focus();

  const startRename = () => {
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
    if (event !== "blur") requestAnimationFrame(focusOptions);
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

  const items: MenuEntry[] = isOwner
    ? [
        { kind: "item", label: "Rename", icon: <Pencil size={16} />, onSelect: startRename },
        { kind: "separator" },
        {
          kind: "item",
          label: "Delete",
          icon: <Trash2 size={16} />,
          danger: true,
          onSelect: () => onDelete(canvas),
        },
      ]
    : [
        {
          kind: "item",
          label: "Leave canvas",
          icon: <DoorOpen size={16} />,
          danger: true,
          onSelect: () => onLeave(canvas),
        },
      ];

  return (
    <article className={cx(styles.card, layout === "list" && styles.row)}>
      <div className={styles.thumbnail}>
        {canvas.thumbnail ? (
          // A PNG or JPEG data URL (checked by the server); next/image cannot optimize those.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className={styles.thumbnailImage}
            src={canvas.thumbnail}
            alt=""
            width={THUMBNAIL_WIDTH}
            height={THUMBNAIL_HEIGHT}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className={styles.placeholder} aria-hidden="true" />
        )}
      </div>
      <div className={styles.body}>
        {editing ? (
          <input
            className={styles.titleInput}
            aria-label="Canvas title"
            value={draft}
            maxLength={CANVAS_TITLE_MAX}
            // eslint-disable-next-line jsx-a11y/no-autofocus -- the rename field appears because the user chose Rename; focus belongs in it
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onInputKeyDown}
            onBlur={() => finishRename("blur")}
          />
        ) : (
          <h2 className={styles.title}>
            <Link ref={linkRef} href={`/canvas/${canvas.id}`} className={styles.link}>
              {canvas.title}
            </Link>
          </h2>
        )}
        <div className={styles.meta}>
          <span className={styles.edited}>{formatEdited(canvas.updatedAt, now)}</span>
          {layout === "list" ? (
            <span className={styles.roleText}>{ROLE_LABELS[canvas.role]}</span>
          ) : (
            !isOwner && <Badge>{ROLE_LABELS[canvas.role]}</Badge>
          )}
        </div>
      </div>
      {!editing && (
        <div ref={optionsRef} className={styles.options}>
          <Menu
            label={`Options for ${canvas.title}`}
            iconOnly
            trigger={<MoreHorizontal size={18} aria-hidden="true" />}
            items={items}
            placement="bottom-end"
          />
        </div>
      )}
    </article>
  );
}
