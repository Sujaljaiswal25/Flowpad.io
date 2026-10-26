import type { CanvasElement } from "../elements/element.js";
import { changedBySomeoneElse } from "../sync/conflict.js";
import type { LocalVersion } from "../sync/conflict.js";
import { bumpElement } from "../elements/element-factory.js";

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

/** id -> the copy this user's last local commit produced (kept by the editor store). */
export type LocalVersions = ReadonlyMap<string, LocalVersion>;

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

interface SideResult {
  /** The elements to commit, as new versions of the current ones. */
  elements: CanvasElement[];
  /** Ids someone else changed since this user's last local commit of them (not applied). */
  skipped: string[];
  /** The entry cut down to what was applied (null: nothing was). */
  rest: HistoryEntry | null;
}

/** The elements to commit to reach one side of an entry, as new versions of `current`. */
function applySide(
  entry: HistoryEntry,
  side: "before" | "after",
  current: ReadonlyMap<string, CanvasElement>,
  lastLocal: LocalVersions,
): SideResult {
  const target = byId(entry[side]);
  const other = byId(side === "before" ? entry.after : entry.before);
  const ids = [...new Set([...entry.after, ...entry.before].map((el) => el.id))];
  const elements: CanvasElement[] = [];
  const skipped: string[] = [];
  for (const id of ids) {
    const now = current.get(id);
    // Someone else changed it since my last local commit (edit, delete or a reconnect
    // merge): undo and redo never overwrite or bring back other people's work.
    if (changedBySomeoneElse(now, lastLocal.get(id))) {
      skipped.push(id);
      continue;
    }
    // Deleted since this entry left it alive, by a commit of mine without history: never
    // brought back either.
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
    elements.push(
      bumpElement({ ...state, version: base.version, versionNonce: base.versionNonce }),
    );
  }
  const applied = new Set(elements.map((el) => el.id));
  const rest =
    applied.size === 0
      ? null
      : {
          before: entry.before.filter((el) => applied.has(el.id)),
          after: entry.after.filter((el) => applied.has(el.id)),
        };
  return { elements, skipped, rest };
}

export interface HistoryStep {
  history: History;
  /** What to commit (empty when every element was skipped). */
  elements: CanvasElement[];
  /** Ids skipped because someone else changed them since (show a notice when non-empty). */
  skipped: string[];
  entry: HistoryEntry;
}

/**
 * Undoes the latest entry: its before-state as new versions. Elements someone else changed
 * since (their current version or nonce differs from `lastLocal`) are skipped; only the rest
 * moves to the redo stack, and an entry with nothing left is dropped. Null if there is none.
 */
export function undo(
  history: History,
  current: ReadonlyMap<string, CanvasElement>,
  lastLocal: LocalVersions,
): HistoryStep | null {
  const entry = history.undoStack[history.undoStack.length - 1];
  if (!entry) return null;
  const { elements, skipped, rest } = applySide(entry, "before", current, lastLocal);
  return {
    history: {
      undoStack: history.undoStack.slice(0, -1),
      redoStack: rest ? [...history.redoStack, rest] : history.redoStack,
    },
    elements,
    skipped,
    entry,
  };
}

/** Redoes the latest undone entry: its after-state as new versions, skipping like undo. */
export function redo(
  history: History,
  current: ReadonlyMap<string, CanvasElement>,
  lastLocal: LocalVersions,
): HistoryStep | null {
  const entry = history.redoStack[history.redoStack.length - 1];
  if (!entry) return null;
  const { elements, skipped, rest } = applySide(entry, "after", current, lastLocal);
  return {
    history: {
      undoStack: rest ? [...history.undoStack, rest] : history.undoStack,
      redoStack: history.redoStack.slice(0, -1),
    },
    elements,
    skipped,
    entry,
  };
}
