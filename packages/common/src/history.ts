import type { CanvasElement } from "./element.js";
import { bumpElement } from "./element-factory.js";

// Undo and redo (LLD 8.9). Pure: entries hold element states before and after an action.
// Undo and redo re-apply a state as NEW versions (version + 1, new nonce), never rewinding,
// so they sync like any other edit. History lives in memory only.

export interface HistoryEntry {
  /** States before the action. An element missing here was created by the action. */
  before: CanvasElement[];
  /** States after the action. */
  after: CanvasElement[];
}

export interface History {
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
}

export const MAX_HISTORY = 100;

const SYNC_FIELDS = new Set(["version", "versionNonce", "updatedAt"]);

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, i) => deepEqual(value, b[i]));
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ra = a as Record<string, unknown>;
    const rb = b as Record<string, unknown>;
    const keys = new Set([...Object.keys(ra), ...Object.keys(rb)]);
    for (const key of keys) if (!deepEqual(ra[key], rb[key])) return false;
    return true;
  }
  return false;
}

/** Same element content, ignoring version, versionNonce and updatedAt. Points by value. */
export function sameContent(a: CanvasElement, b: CanvasElement): boolean {
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(ra), ...Object.keys(rb)]);
  for (const key of keys) {
    if (SYNC_FIELDS.has(key)) continue;
    if (!deepEqual(ra[key], rb[key])) return false;
  }
  return true;
}

const byId = (elements: readonly CanvasElement[]) => new Map(elements.map((el) => [el.id, el]));

/**
 * Drops elements whose state did not really change (same content before and after, or
 * created and deleted within the entry). Null when nothing is left.
 */
export function pruneNoOps(entry: HistoryEntry): HistoryEntry | null {
  const before = byId(entry.before);
  const keep = new Set<string>();
  for (const after of entry.after) {
    const old = before.get(after.id);
    const unchanged = old ? sameContent(old, after) : after.isDeleted;
    if (!unchanged) keep.add(after.id);
  }
  if (keep.size === 0) return null;
  return {
    before: entry.before.filter((el) => keep.has(el.id)),
    after: entry.after.filter((el) => keep.has(el.id)),
  };
}

/** One entry for two consecutive ones: the first before and the latest after per element. */
export function mergeEntries(first: HistoryEntry, second: HistoryEntry): HistoryEntry {
  const touched = new Set([...first.before, ...first.after].map((el) => el.id));
  const before = [...first.before, ...second.before.filter((el) => !touched.has(el.id))];
  const after = byId(first.after);
  for (const el of second.after) after.set(el.id, el);
  return { before, after: [...after.values()] };
}

export function emptyHistory(): History {
  return { undoStack: [], redoStack: [] };
}

/** Records an action: clears the redo stack and keeps at most `max` entries. */
export function pushEntry(history: History, entry: HistoryEntry, max = MAX_HISTORY): History {
  const pruned = pruneNoOps(entry);
  if (!pruned) return history;
  return { undoStack: [...history.undoStack, pruned].slice(-max), redoStack: [] };
}

/** The elements to commit to reach one side of an entry, as new versions of `current`. */
function applySide(
  entry: HistoryEntry,
  side: "before" | "after",
  current: ReadonlyMap<string, CanvasElement>,
): CanvasElement[] {
  const target = byId(entry[side]);
  const other = byId(side === "before" ? entry.after : entry.before);
  const ids = [...new Set([...entry.after, ...entry.before].map((el) => el.id))];
  const result: CanvasElement[] = [];
  for (const id of ids) {
    const now = current.get(id);
    // Deleted since this entry left it alive: a collaborator deleted it (local deletes are
    // their own, later entries). Undo and redo never bring back someone else's deletion.
    const left = other.get(id);
    if (now?.isDeleted && left && !left.isDeleted) continue;
    let state = target.get(id);
    if (!state) {
      // Missing on this side: the element did not exist there, so it becomes a tombstone.
      const base = now ?? other.get(id);
      if (!base) continue;
      state = { ...base, isDeleted: true };
    }
    const base = now ?? state;
    result.push(bumpElement({ ...state, version: base.version, versionNonce: base.versionNonce }));
  }
  return result;
}

/** Undoes the latest entry: its before-state as new versions. Null if there is none. */
export function undo(
  history: History,
  current: ReadonlyMap<string, CanvasElement>,
): { history: History; elements: CanvasElement[]; entry: HistoryEntry } | null {
  const entry = history.undoStack[history.undoStack.length - 1];
  if (!entry) return null;
  return {
    history: {
      undoStack: history.undoStack.slice(0, -1),
      redoStack: [...history.redoStack, entry],
    },
    elements: applySide(entry, "before", current),
    entry,
  };
}

/** Redoes the latest undone entry: its after-state as new versions. Null if there is none. */
export function redo(
  history: History,
  current: ReadonlyMap<string, CanvasElement>,
): { history: History; elements: CanvasElement[]; entry: HistoryEntry } | null {
  const entry = history.redoStack[history.redoStack.length - 1];
  if (!entry) return null;
  return {
    history: {
      undoStack: [...history.undoStack, entry],
      redoStack: history.redoStack.slice(0, -1),
    },
    elements: applySide(entry, "after", current),
    entry,
  };
}
