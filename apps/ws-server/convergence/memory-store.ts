import type { CanvasElement, Role } from "@repo/common";
import type { Membership, RoomStore, SaveOutcome } from "../src/store/types.js";

// An in-memory RoomStore standing in for the database (the "truth" for memberships), with
// chaos switches: failing saves and a canvas that disappears.

export interface SavedSnapshot {
  at: number;
  elements: Map<string, CanvasElement>;
}

export function createMemoryStore(canvasId: string, initial: CanvasElement[]) {
  const members = new Map<string, Membership>();
  let persisted: CanvasElement[] = structuredClone(initial);
  let exists = true;
  let failing = false;
  /** Off while the harness measures its heap (the snapshot log is the harness's own data). */
  let recordSnapshots = true;
  const state = {
    members,
    /** Successful saves, in order (the last one is what the database holds). */
    snapshots: [] as SavedSnapshot[],
    saveCalls: 0,
    failedSaves: 0,
    /** Saves attempted while failing must not count as saved. */
    savedWhileFailing: 0,
  };

  const store: RoomStore = {
    async load(id) {
      if (id !== canvasId || !exists) return null;
      return structuredClone(persisted);
    },
    async save(id, elements, at): Promise<SaveOutcome> {
      state.saveCalls++;
      if (id !== canvasId || !exists) return "missing";
      if (failing) {
        state.failedSaves++;
        throw new Error("simulated database outage");
      }
      persisted = structuredClone(elements);
      if (recordSnapshots)
        state.snapshots.push({
          at: at.getTime(),
          elements: new Map(persisted.map((element) => [element.id, element])),
        });
      return "saved";
    },
    async getMembership(userId, id) {
      if (id !== canvasId || !exists) return null;
      const member = members.get(userId);
      return member ? { ...member } : null;
    },
  };

  return {
    store,
    state,
    setRole(userId: string, role: Role) {
      members.set(userId, { role, name: userId });
    },
    removeMember(userId: string) {
      members.delete(userId);
    },
    roleOf: (userId: string): Role | null => members.get(userId)?.role ?? null,
    setFailing(value: boolean) {
      failing = value;
    },
    isFailing: () => failing,
    setRecordSnapshots(value: boolean) {
      recordSnapshots = value;
    },
    deleteCanvas() {
      exists = false;
      members.clear();
    },
    exists: () => exists,
    persisted: () => new Map(persisted.map((element) => [element.id, element])),
  };
}

export type MemoryStore = ReturnType<typeof createMemoryStore>;
