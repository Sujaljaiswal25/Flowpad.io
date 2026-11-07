// Times commit() in the 1,000-element stress scene (LLD 8.8, target under ~5 ms), including the
// bound-arrow recompute. Development only. Run from apps/web: npx tsx scripts/measure-commit.ts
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

{
  const { store, scene } = setup();
  const arrow = scene.find((el) => el.type === "arrow" && el.startBinding);
  const id = arrow?.type === "arrow" ? (arrow.startBinding?.elementId ?? "") : "";
  time("commit 1 shape + its bound arrow", 300, (i) => {
    const shape = store.getState().elements.get(id) as CanvasElement;
    store.getState().commit([{ ...shape, x: shape.x + (i % 2 ? 1 : -1) }], { history: true });
  });
}
{
  const { store, scene } = setup();
  const ids = scene
    .filter((el) => el.type === "rectangle")
    .slice(0, 300)
    .map((el) => el.id);
  time("commit 300 shapes (one move step)", 100, (i) => {
    const { elements } = store.getState();
    const moved = ids.map((id) => {
      const el = elements.get(id) as CanvasElement;
      return { ...el, x: el.x + (i % 2 ? 1 : -1) };
    });
    store.getState().commit(moved, { history: true });
  });
}
