import { CANVAS_LIST_LIMIT, type CanvasSummary } from "@repo/common";

// What the dashboard shows from the list GET /canvases returned (U5.2): pure, client-side
// (the list is at most CANVAS_LIST_LIMIT canvases).

export type ListTab = "all" | "owned" | "shared";
export type ListSort = "edited" | "name";
export interface ListFilter {
  query: string;
  tab: ListTab;
  sort: ListSort;
}

export type EmptyState = "none" | "no-results" | "no-owned" | "no-shared";

// Case and accents ignored, numbers in numeric order ("Plan 2" before "Plan 10").
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

function inTab(canvas: CanvasSummary, tab: ListTab): boolean {
  if (tab === "owned") return canvas.role === "OWNER";
  if (tab === "shared") return canvas.role !== "OWNER";
  return true;
}

function compare(sort: ListSort) {
  return (a: CanvasSummary, b: CanvasSummary): number => {
    const primary =
      sort === "name"
        ? collator.compare(a.title, b.title)
        : Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    return primary || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  };
}

/** The canvases to show, in order. A new array; the input is never changed. */
export function visibleCanvases(canvases: readonly CanvasSummary[], filter: ListFilter) {
  const query = filter.query.trim().toLocaleLowerCase();
  return canvases
    .filter((c) => inTab(c, filter.tab))
    .filter((c) => !query || c.title.toLocaleLowerCase().includes(query))
    .sort(compare(filter.sort));
}

/** Which empty state to show, or null when at least one canvas is visible. */
export function emptyStateFor(
  canvases: readonly CanvasSummary[],
  filter: ListFilter,
): EmptyState | null {
  if (canvases.length === 0) return "none";
  if (visibleCanvases(canvases, filter).length > 0) return null;
  if (filter.query.trim()) return "no-results";
  return filter.tab === "shared" ? "no-shared" : "no-owned";
}

/**
 * After a delete or leave removed `removedId` from the visible list: the id of the card to
 * focus (the next one, else the previous one), or null (focus New canvas instead).
 */
export function focusAfterRemoval(visibleIds: readonly string[], removedId: string) {
  const index = visibleIds.indexOf(removedId);
  if (index === -1) return null;
  return visibleIds[index + 1] ?? visibleIds[index - 1] ?? null;
}

/** The server returned its maximum, so older canvases may be missing from the list. */
export function listIsCapped(count: number): boolean {
  return count === CANVAS_LIST_LIMIT;
}
