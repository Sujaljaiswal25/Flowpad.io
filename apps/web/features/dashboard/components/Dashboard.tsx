"use client";

import { CANVAS_LIST_LIMIT, type CanvasSummary } from "@repo/common";
import { LayoutGrid, List, Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/shared/ui/Button";
import { IconButton } from "@/shared/ui/IconButton";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { Select } from "@/shared/ui/Select";
import { Skeleton } from "@/shared/ui/Skeleton";
import { TextField } from "@/shared/ui/TextField";
import { cx } from "@/shared/ui/lib/overlay";
import { useCanvases } from "../hooks/use-canvases";
import { useNow } from "../hooks/use-now";
import {
  emptyStateFor,
  focusAfterRemoval,
  listIsCapped,
  visibleCanvases,
  type ListSort,
  type ListTab,
} from "../lib/canvas-filter";
import { parseViewCookie, serializeViewCookie, type DashboardView } from "../lib/view-cookie";
import { CanvasCard } from "./CanvasCard";
import { DeleteCanvasDialog } from "./DeleteCanvasDialog";
import { EmptyIllustration } from "./EmptyIllustration";
import { LeaveCanvasDialog } from "./LeaveCanvasDialog";
import styles from "./Dashboard.module.css";

const TABS = [
  { value: "all", label: "All" },
  { value: "owned", label: "Owned by me" },
  { value: "shared", label: "Shared with me" },
] as const;

const SORTS = [
  { value: "edited", label: "Last edited" },
  { value: "name", label: "Name A to Z" },
] as const;

const VIEWS = [
  { value: "grid", label: "Grid", icon: <LayoutGrid size={16} />, iconOnly: true },
  { value: "list", label: "List", icon: <List size={16} />, iconOnly: true },
] as const;

const SKELETON_CARDS = 6;
const COUNT_DEBOUNCE_MS = 300;

type Confirming = { kind: "delete" | "leave"; canvas: CanvasSummary };

const countText = (count: number, searching: boolean) =>
  `${count} ${count === 1 ? "canvas" : "canvases"}${searching ? " found" : ""}`;

/**
 * The signed-in home (U5.2): list, search, filter, sort, grid or list, create, rename,
 * delete and leave. Rendered inside SessionGate and the app shell, so only on the client
 * (the view cookie is read during the first render without a hydration mismatch).
 */
export function Dashboard() {
  const { list, message, dismissMessage, creating, create, retry, rename, remove, leave } =
    useCanvases();
  const now = useNow();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<ListTab>("all");
  const [sort, setSort] = useState<ListSort>("edited");
  const [view, setView] = useState<DashboardView>(() =>
    typeof document === "undefined" ? "grid" : parseViewCookie(document.cookie),
  );
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [announced, setAnnounced] = useState("");
  const newCanvasRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const links = useRef(new Map<string, HTMLAnchorElement>());
  /** After a delete or leave: the removed card, and the card to focus ("" = New canvas). */
  const pendingFocus = useRef<{ removed: string; target: string } | null>(null);

  const canvases = useMemo(() => (list.status === "ready" ? list.canvases : []), [list]);
  const filter = useMemo(() => ({ query, tab, sort }), [query, tab, sort]);
  const visible = useMemo(() => visibleCanvases(canvases, filter), [canvases, filter]);
  const empty = list.status === "ready" ? emptyStateFor(canvases, filter) : null;
  const searching = query.trim() !== "";

  // The polite count waits until typing pauses, so a screen reader is not flooded.
  useEffect(() => {
    if (list.status !== "ready") return;
    const timer = setTimeout(
      () => setAnnounced(countText(visible.length, searching)),
      COUNT_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [list.status, visible.length, searching]);

  // After a delete or leave (the list just changed): the next card's link, the previous
  // one, or New canvas.
  useEffect(() => {
    const pending = pendingFocus.current;
    // Only once the card is gone (a background refetch may re-render before that).
    if (!pending || visible.some((c) => c.id === pending.removed)) return;
    pendingFocus.current = null;
    (links.current.get(pending.target) ?? newCanvasRef.current)?.focus();
  }, [visible]);

  const chooseView = (next: DashboardView) => {
    setView(next);
    document.cookie = serializeViewCookie(next, { secure: location.protocol === "https:" });
  };

  const openConfirm = (kind: Confirming["kind"], canvas: CanvasSummary) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setConfirming({ kind, canvas });
  };

  const closeConfirm = () => {
    setConfirming(null);
    opener.current?.focus();
  };

  const confirmRemoval = async () => {
    if (!confirming) return null;
    const { kind, canvas } = confirming;
    const next = focusAfterRemoval(
      visible.map((c) => c.id),
      canvas.id,
    );
    // Set before the request: the list can re-render (and run the focus effect) as soon
    // as the card is removed, before this function resumes. "" means New canvas.
    pendingFocus.current = { removed: canvas.id, target: next ?? "" };
    const failure = kind === "delete" ? await remove(canvas.id) : await leave(canvas.id);
    if (failure) pendingFocus.current = null;
    else setConfirming(null);
    return failure;
  };

  const clearSearch = () => {
    setQuery("");
    searchRef.current?.focus();
  };

  const newCanvasButton = (
    <Button icon={<Plus size={16} />} loading={creating} onClick={() => void create()}>
      {creating ? "Creating…" : "New canvas"}
    </Button>
  );

  return (
    <main className={styles.main}>
      <div className={styles.header}>
        <h1 className={styles.heading}>Your canvases</h1>
        <Button
          ref={newCanvasRef}
          icon={<Plus size={16} />}
          loading={creating}
          onClick={() => void create()}
        >
          {creating ? "Creating…" : "New canvas"}
        </Button>
      </div>

      <div className={styles.controls}>
        <TextField
          id="dashboard-search"
          className={styles.search}
          label="Search canvases"
          type="search"
          placeholder="Search canvases"
          autoComplete="off"
          value={query}
          onChange={setQuery}
          inputRef={searchRef}
          trailing={
            query ? (
              <IconButton
                aria-label="Clear search"
                size="sm"
                icon={<X size={14} />}
                onClick={clearSearch}
              />
            ) : null
          }
        />
        <SegmentedControl label="Show" options={TABS} value={tab} onChange={setTab} />
        <div className={styles.controlsEnd}>
          <Select
            id="dashboard-sort"
            label="Sort"
            hideLabel
            options={SORTS}
            value={sort}
            onChange={setSort}
          />
          <SegmentedControl label="Layout" options={VIEWS} value={view} onChange={chooseView} />
        </div>
      </div>

      <p className={styles.count} role="status">
        {announced}
      </p>
      {list.status === "ready" && listIsCapped(canvases.length) && (
        <p className={styles.capped}>
          Showing your {CANVAS_LIST_LIMIT} most recent canvases. Search covers these only.
        </p>
      )}

      {message && (
        <div className={styles.alert} role="alert">
          <p>{message}</p>
          <Button variant="ghost" size="sm" onClick={dismissMessage}>
            Dismiss
          </Button>
        </div>
      )}

      {list.status === "loading" && (
        <ul
          className={cx(styles.list, view === "grid" ? styles.grid : styles.rows)}
          aria-hidden="true"
        >
          {Array.from({ length: SKELETON_CARDS }, (_, index) => (
            <li key={index} className={view === "grid" ? styles.skeletonCard : styles.skeletonRow}>
              <Skeleton className={styles.skeletonThumb} />
              <Skeleton width="60%" height={14} />
              <Skeleton width="35%" height={12} />
            </li>
          ))}
        </ul>
      )}
      {list.status === "loading" && <p className={styles.srOnly}>Loading your canvases…</p>}

      {list.status === "error" && (
        <div className={styles.state} role="alert">
          <h2 className={styles.stateTitle}>Couldn&apos;t load your canvases</h2>
          <p className={styles.stateText}>{list.message}</p>
          <Button onClick={retry}>Retry</Button>
        </div>
      )}

      {empty === "none" && (
        <div className={styles.state}>
          <EmptyIllustration />
          <h2 className={styles.stateTitle}>Create your first canvas</h2>
          <p className={styles.stateText}>Draw a diagram, then share it with a link.</p>
          {newCanvasButton}
        </div>
      )}
      {empty === "no-results" && (
        <div className={styles.state}>
          <h2 className={styles.stateTitle}>No canvases match &ldquo;{query.trim()}&rdquo;</h2>
          <Button variant="secondary" onClick={clearSearch}>
            Clear search
          </Button>
        </div>
      )}
      {empty === "no-shared" && (
        <div className={styles.state}>
          <h2 className={styles.stateTitle}>No shared canvases yet</h2>
          <p className={styles.stateText}>Open a share link to join one.</p>
        </div>
      )}
      {empty === "no-owned" && (
        <div className={styles.state}>
          <h2 className={styles.stateTitle}>You haven&apos;t created a canvas yet</h2>
          {newCanvasButton}
        </div>
      )}

      {visible.length > 0 && (
        <ul className={cx(styles.list, view === "grid" ? styles.grid : styles.rows)}>
          {visible.map((canvas) => (
            <li key={canvas.id}>
              <CanvasCard
                canvas={canvas}
                now={now}
                layout={view}
                linkRef={(element) => {
                  if (element) links.current.set(canvas.id, element);
                  else links.current.delete(canvas.id);
                }}
                onRename={(id, previousTitle, title) => void rename(id, previousTitle, title)}
                onDelete={(c) => openConfirm("delete", c)}
                onLeave={(c) => openConfirm("leave", c)}
              />
            </li>
          ))}
        </ul>
      )}

      {confirming?.kind === "delete" && (
        <DeleteCanvasDialog
          title={confirming.canvas.title}
          onClose={closeConfirm}
          onConfirm={confirmRemoval}
        />
      )}
      {confirming?.kind === "leave" && (
        <LeaveCanvasDialog
          title={confirming.canvas.title}
          onClose={closeConfirm}
          onConfirm={confirmRemoval}
        />
      )}
    </main>
  );
}
