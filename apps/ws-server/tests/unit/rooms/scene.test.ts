import { MAX_CANVAS_ELEMENTS, TOMBSTONE_TTL_MS } from "@repo/common";
import { describe, expect, it } from "vitest";
import { rect, rects } from "../../fixtures/elements.js";
import {
  applyElementsUpdate,
  createScene,
  DEFAULT_SCENE_LIMITS,
  liveCount,
  pruneExpiredTombstones,
  sceneElements,
} from "../../../src/rooms/scene.js";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-10-18T12:00:00Z");

describe("applyElementsUpdate", () => {
  it("accepts newer elements and new ids, and does not change the input scene", () => {
    const scene = createScene([rect("a", { version: 2 })]);
    const incoming = [rect("a", { version: 3 }), rect("b")];
    const result = applyElementsUpdate(scene, incoming);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.accepted).toEqual(incoming);
    expect(result.rejected).toEqual([]);
    expect(result.scene.elements.get("a")?.version).toBe(3);
    expect(scene.elements.get("a")?.version).toBe(2);
    expect(scene.elements.has("b")).toBe(false);
  });

  it("rejects stale elements and returns the server copy", () => {
    const server = rect("a", { version: 5, versionNonce: 10 });
    const scene = createScene([server]);
    const result = applyElementsUpdate(scene, [
      rect("a", { version: 4 }),
      rect("a", { version: 5, versionNonce: 20 }), // same version, higher nonce loses
    ]);
    expect(result.ok && result.accepted).toEqual([]);
    expect(result.ok && result.rejected).toEqual([server, server]);
  });

  it("takes tombstones by the same rule and keeps them in the scene", () => {
    const scene = createScene([rect("a")]);
    const result = applyElementsUpdate(scene, [rect("a", { version: 2, isDeleted: true })]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.scene.elements.get("a")?.isDeleted).toBe(true);
    expect(liveCount(result.scene)).toBe(0);
    expect(result.scene.elements.size).toBe(1);
  });

  it("rejects an update that would push the live count above 5,000 (CANVAS_FULL)", () => {
    const scene = createScene(rects(MAX_CANVAS_ELEMENTS - 1));
    expect(applyElementsUpdate(scene, [rect("new-1")]).ok).toBe(true);
    const full = applyElementsUpdate(scene, [rect("new-1"), rect("new-2")]);
    expect(full).toEqual({ ok: false, code: "CANVAS_FULL" });
  });

  it("still allows edits and deletes at the live cap", () => {
    const scene = createScene(rects(MAX_CANVAS_ELEMENTS));
    expect(applyElementsUpdate(scene, [rect("e0", { version: 2, x: 5 })]).ok).toBe(true);
    // Delete one and add one in the same message: the count does not go up.
    const swap = applyElementsUpdate(scene, [
      rect("e1", { version: 2, isDeleted: true }),
      rect("brand-new"),
    ]);
    expect(swap.ok).toBe(true);
  });

  it("prunes the oldest tombstones first when the stored cap is reached", () => {
    const limits = { ...DEFAULT_SCENE_LIMITS, maxStored: 4 };
    const scene = createScene([
      rect("live"),
      rect("old", { isDeleted: true, updatedAt: NOW - 3 * DAY }),
      rect("older", { isDeleted: true, updatedAt: NOW - 5 * DAY }),
      rect("newest", { isDeleted: true, updatedAt: NOW - DAY }),
    ]);
    const result = applyElementsUpdate(scene, [rect("x"), rect("y")], limits);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect([...result.scene.elements.keys()].sort()).toEqual(["live", "newest", "x", "y"]);
    expect(result.pruned).toBe(2);
  });

  it("never prunes a tombstone accepted in the same message", () => {
    const limits = { ...DEFAULT_SCENE_LIMITS, maxStored: 2 };
    const scene = createScene([rect("a"), rect("b")]);
    const result = applyElementsUpdate(
      scene,
      [rect("a", { version: 2, isDeleted: true, updatedAt: 1 }), rect("c")],
      limits,
    );
    expect(result).toEqual({ ok: false, code: "CANVAS_FULL" });
  });

  it("rejects when the stored cap cannot be met by pruning", () => {
    const limits = { ...DEFAULT_SCENE_LIMITS, maxStored: 3 };
    const scene = createScene(rects(3));
    expect(applyElementsUpdate(scene, [rect("extra")], limits)).toEqual({
      ok: false,
      code: "CANVAS_FULL",
    });
  });

  it("rejects an update that would make the serialized scene too large", () => {
    const one = createScene([rect("a")]);
    const limits = { ...DEFAULT_SCENE_LIMITS, maxBytes: one.bytes * 2 };
    const scene = createScene([rect("a")]);
    expect(applyElementsUpdate(scene, [rect("b")], limits).ok).toBe(true);
    const big = rect("c", { type: "text", text: "x".repeat(2000) } as never);
    expect(applyElementsUpdate(scene, [rect("b"), big], limits)).toEqual({
      ok: false,
      code: "CANVAS_FULL",
    });
  });
});

describe("createScene", () => {
  it("measures the serialized size of the elements array", () => {
    const elements = [rect("a"), rect("b", { x: 12.5 })];
    const scene = createScene(elements);
    expect(scene.bytes).toBe(Buffer.byteLength(JSON.stringify(elements)));
    expect(createScene([]).bytes).toBe(2);
    expect(sceneElements(scene)).toEqual(elements);
  });

  it("keeps the measured size right after updates", () => {
    const result = applyElementsUpdate(createScene([rect("a")]), [
      rect("a", { version: 2, x: 123456 }),
      rect("b"),
    ]);
    if (!result.ok) throw new Error("expected ok");
    expect(result.scene.bytes).toBe(Buffer.byteLength(JSON.stringify(sceneElements(result.scene))));
  });
});

describe("pruneExpiredTombstones", () => {
  it("drops tombstones older than 30 days and keeps everything else", () => {
    const scene = createScene([
      rect("live-old", { updatedAt: NOW - 90 * DAY }),
      rect("dead-old", { isDeleted: true, updatedAt: NOW - TOMBSTONE_TTL_MS - 1 }),
      rect("dead-recent", { isDeleted: true, updatedAt: NOW - 29 * DAY }),
    ]);
    const { scene: pruned, pruned: count } = pruneExpiredTombstones(scene, NOW);
    expect([...pruned.elements.keys()]).toEqual(["live-old", "dead-recent"]);
    expect(count).toBe(1);
    expect(pruned.bytes).toBe(Buffer.byteLength(JSON.stringify(sceneElements(pruned))));
  });

  it("treats a future updatedAt (client clock ahead) as now", () => {
    const scene = createScene([rect("future", { isDeleted: true, updatedAt: NOW + 400 * DAY })]);
    expect(pruneExpiredTombstones(scene, NOW).pruned).toBe(0);
    // Its age is 0 for as long as the date is in the future.
    expect(pruneExpiredTombstones(scene, NOW + 29 * DAY).pruned).toBe(0);
  });

  it("returns the same scene when nothing expired", () => {
    const scene = createScene([rect("a")]);
    expect(pruneExpiredTombstones(scene, NOW).scene).toBe(scene);
  });
});
