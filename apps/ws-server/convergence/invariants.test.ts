import { createElement, type CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { checkDeleteStops, checkLostWrites, copyKey } from "./invariants.js";
import type { CommitRecord } from "./sim-client.js";

// The harness's exemptions must stay narrow (task 4.7 review): each test shows what is still
// a failure next to what is exempt.

const rect = (id: string, version: number) =>
  ({ ...createElement({ type: "rectangle", id } as never), version }) as CanvasElement;

const commit = (id: string, version: number, t: number): CommitRecord => ({
  t,
  id,
  version,
  versionNonce: 1,
  isDeleted: false,
  cause: "move",
  storeRole: "EDITOR",
  dbRole: "EDITOR",
  prevDeleted: false,
  wasActive: false,
  heldTombstone: false,
  heldMaxVersion: null,
});

describe("checkDeleteStops (a canvas deleted while clients are joined or rejoining)", () => {
  it("a client joined on the closing connection must get 'not_found' (deleted by the owner)", () => {
    expect(checkDeleteStops([{ client: 0, reason: "not_found", joined: true }])).toEqual([]);
    const failures = checkDeleteStops([{ client: 0, reason: "unavailable", joined: true }]);
    expect(failures.map((f) => f.label)).toEqual(["WRONG_DELETE_STOP"]);
  });

  it("'unavailable' only for a client whose 4404 answered a rejoin", () => {
    expect(checkDeleteStops([{ client: 1, reason: "unavailable", joined: false }])).toEqual([]);
    const failures = checkDeleteStops([{ client: 1, reason: "not_found", joined: false }]);
    expect(failures.map((f) => f.label)).toEqual(["WRONG_DELETE_STOP"]);
  });

  it("no stop, or any other stop, is still CANVAS_DELETE_NOT_SEEN", () => {
    const failures = checkDeleteStops([
      { client: 2, reason: null, joined: null },
      { client: 3, reason: "forbidden", joined: true },
    ]);
    expect(failures.map((f) => f.label)).toEqual([
      "CANVAS_DELETE_NOT_SEEN",
      "CANVAS_DELETE_NOT_SEEN",
    ]);
  });
});

describe("checkLostWrites: a client stopped by a 401 (sentBeforeStop)", () => {
  const sent = commit("a", 5, 100);
  const unsent = commit("b", 4, 200); // Made offline before the stop: never reached the server.
  const afterStop = commit("c", 3, 400);
  const scene = new Map<string, CanvasElement>([
    ["a", rect("a", 2)],
    ["b", rect("b", 1)],
    ["c", rect("c", 1)],
  ]);

  it("a copy it SENT before its stop is still checked (lost = failure)", () => {
    const failures = checkLostWrites(scene, [
      {
        index: 7,
        commits: [sent, unsent, afterStop],
        resets: [],
        lostAccessAt: null,
        sentBeforeStop: new Set([copyKey(sent)]),
      },
    ]);
    expect(failures.map((f) => (f.detail as { id: string }).id)).toEqual(["a"]);
  });

  it("without the exemption all three are failures (the exemption is what removes b and c)", () => {
    const failures = checkLostWrites(scene, [
      { index: 7, commits: [sent, unsent, afterStop], resets: [], lostAccessAt: null },
    ]);
    expect(failures.map((f) => (f.detail as { id: string }).id).sort()).toEqual(["a", "b", "c"]);
  });

  it("a sent copy that survived passes", () => {
    const failures = checkLostWrites(new Map([...scene, ["a", rect("a", 5)]]), [
      {
        index: 7,
        commits: [sent, unsent, afterStop],
        resets: [],
        lostAccessAt: null,
        sentBeforeStop: new Set([copyKey(sent)]),
      },
    ]);
    expect(failures).toEqual([]);
  });
});
