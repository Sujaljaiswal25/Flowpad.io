// Times applyRemoteElements in the 1,000-element stress scene (task 4.6, LLD 8.8): one call
// is one animation frame of the FrameBatcher, so it must stay well under 16 ms (target under
// ~5 ms, like commit). Store only: rendering is not measured here. Development only. Run from
// apps/web: npx tsx scripts/measure-remote.ts
import type { CanvasElement } from "@repo/common";
import { generateStressScene } from "@/features/editor/lib/stress-scene";
import { createEditorStore } from "@/features/editor/store/editor-store";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { fakeMeasure } from "@/shared/test/fake-measure";

const adapter: SyncAdapter = {
  status: "saved",
  load: async () => [],
  sendElements: () => {},
  subscribeStatus: () => () => {},
  dispose: () => {},
};

function setup() {
  const store = createEditorStore(adapter, { measureText: fakeMeasure });
  const scene = generateStressScene({
    layout: "dense",
    origin: { x: 0, y: 0 },
    measure: fakeMeasure,
  });
  store.getState().hydrate(scene);
  return { store, scene };
}

function time(label: string, runs: number, fn: (i: number) => void) {
  for (let i = 0; i < 20; i++) fn(i); // warm up
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    fn(i);
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  const at = (q: number) =>
    samples[Math.min(samples.length - 1, Math.floor(q * samples.length))] ?? 0;
  console.log(`${label}: median ${at(0.5).toFixed(2)} ms, p95 ${at(0.95).toFixed(2)} ms`);
}

/** Someone else's next copy of each element (version + 1), moved by 1. */
function remoteFrame(elements: ReadonlyMap<string, CanvasElement>, ids: readonly string[]) {
  return ids.map((id) => {
    const el = elements.get(id) as CanvasElement;
    return { ...el, x: el.x + 1, version: el.version + 1, versionNonce: (el.versionNonce + 1) | 0 };
  });
}

for (const count of [1, 50, 300, 1000]) {
  const { store, scene } = setup();
  const ids = scene.slice(0, count).map((el) => el.id);
  time(`remote frame, ${count} updates, idle`, 100, () => {
    store.getState().applyRemoteElements(remoteFrame(store.getState().elements, ids));
  });
}
{
  // Someone drags 300 shapes while I drag 300 others (and some of theirs): half is held back.
  const { store, scene } = setup();
  const shapes = scene.filter((el) => el.type === "rectangle").map((el) => el.id);
  const mine = shapes.slice(0, 300);
  const theirs = shapes.slice(150, 450);
  store.getState().beginMove(mine);
  time("remote frame, 300 updates, during my 300-shape move (150 held)", 100, () => {
    store.getState().applyRemoteElements(remoteFrame(store.getState().elements, theirs));
  });
  store.getState().endMove();
}
{
  // The worst frame for rule 18: tombstones for elements of my move (it lets go of them).
  const { store, scene } = setup();
  const shapes = scene.filter((el) => el.type === "rectangle").map((el) => el.id);
  let round = 0;
  time("remote frame, 50 tombstones of my 300-shape move", 30, () => {
    const ids = shapes.slice(round * 300, round * 300 + 300);
    round = (round + 1) % 2;
    store.getState().hydrate(scene);
    store.getState().beginMove(ids);
    const { elements } = store.getState();
    store
      .getState()
      .applyRemoteElements(
        remoteFrame(elements, ids.slice(0, 50)).map((el) => ({ ...el, isDeleted: true })),
      );
    store.getState().cancelMove();
  });
}
