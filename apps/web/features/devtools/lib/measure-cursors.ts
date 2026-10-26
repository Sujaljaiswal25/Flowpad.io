import { colorForUser, screenToScene } from "@repo/common";
import Konva from "konva";
import type { EditorStoreApi } from "@/features/editor";
import { createCursorBatcher } from "@/shared/sync/cursor-batcher";

// Development only (DevTools "Cursors x20", scripts/measure-cursors.ts): frame rate with
// `users` simulated remote cursors at `hz` updates each, through the real per-frame batcher,
// against a baseline without cursors. Also counts scene layer redraws (should be 0).

export interface CursorReport {
  users: number;
  hz: number;
  baselineFps: number;
  cursorFps: number;
  /** 95th percentile frame time with cursors, ms. */
  cursorP95Ms: number;
  cursorMaxMs: number;
  cursorUpdatesApplied: number;
  sceneDrawsDuringCursors: number;
  overlayDrawsDuringCursors: number;
}

async function frames(durationMs: number): Promise<number[]> {
  const times: number[] = [];
  await new Promise<void>((resolve) => {
    const start = performance.now();
    const tick = (now: number) => {
      times.push(now);
      if (now - start < durationMs) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
  return times.slice(1).map((t, i) => t - (times[i] ?? t));
}

const fps = (deltas: number[]) =>
  Math.round((deltas.length / (deltas.reduce((a, b) => a + b, 0) / 1000)) * 10) / 10;

export async function measureCursors(
  store: EditorStoreApi,
  { users = 20, hz = 20, durationMs = 5000 } = {},
): Promise<CursorReport> {
  const stage = Konva.stages[0];
  const scene = stage?.findOne<Konva.Layer>(".scene");
  const overlay = stage?.findOne<Konva.Layer>(".overlay");
  const { viewport } = store.getState();
  const topLeft = screenToScene({ x: 0, y: 0 }, viewport);
  const bottomRight = screenToScene(
    { x: stage?.width() ?? 1280, y: stage?.height() ?? 800 },
    viewport,
  );

  const baseline = await frames(durationMs);

  const previous = store.getState().collaborators;
  const ids = Array.from({ length: users }, (_, i) => `sim-user-${i}`);
  store
    .getState()
    .setCollaborators(
      new Map([
        ...previous,
        ...ids.map(
          (id, i) => [id, { name: `Simulated ${i + 1}`, color: colorForUser(id) }] as const,
        ),
      ]),
    );
  let applied = 0;
  const batcher = createCursorBatcher((patch) => {
    applied++;
    store.getState().updateRemoteCursors(patch);
  });
  const width = bottomRight.x - topLeft.x;
  const height = bottomRight.y - topLeft.y;
  let step = 0;
  const timer = setInterval(() => {
    step++;
    ids.forEach((id, i) => {
      const angle = step / 10 + i;
      batcher.push(id, {
        x: topLeft.x + width * (0.5 + 0.4 * Math.cos(angle)),
        y: topLeft.y + height * (0.5 + 0.4 * Math.sin(angle * 1.3)),
        lastSeen: Date.now(),
        stale: false,
      });
    });
  }, 1000 / hz);

  let sceneDraws = 0;
  let overlayDraws = 0;
  const onScene = () => sceneDraws++;
  const onOverlay = () => overlayDraws++;
  scene?.on("draw", onScene);
  overlay?.on("draw", onOverlay);
  const withCursors = await frames(durationMs);
  scene?.off("draw", onScene);
  overlay?.off("draw", onOverlay);

  clearInterval(timer);
  batcher.dispose();
  store.getState().clearRemoteCursors();
  store.getState().setCollaborators(previous);

  const sorted = [...withCursors].sort((a, b) => a - b);
  return {
    users,
    hz,
    baselineFps: fps(baseline),
    cursorFps: fps(withCursors),
    cursorP95Ms: Math.round((sorted[Math.floor(sorted.length * 0.95)] ?? 0) * 10) / 10,
    cursorMaxMs: Math.round((sorted[sorted.length - 1] ?? 0) * 10) / 10,
    cursorUpdatesApplied: applied,
    sceneDrawsDuringCursors: sceneDraws,
    overlayDrawsDuringCursors: overlayDraws,
  };
}
