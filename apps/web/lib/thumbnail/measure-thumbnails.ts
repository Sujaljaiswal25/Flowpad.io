import type { CanvasElement } from "@repo/common";
import Konva from "konva";
import { makeThumbnailDataUrl } from "./make-thumbnail";

// Development only (DevTools "Thumbnail x20", scripts/measure-thumbnail.ts): makes the
// thumbnail `runs` times in a row and reports the time and anything left behind.

export interface ThumbnailReport {
  runs: number;
  medianMs: number;
  maxMs: number;
  /** Data URL length of the last thumbnail (0 if none was made). */
  length: number;
  stagesBefore: number;
  stagesAfter: number;
  canvasesBefore: number;
  canvasesAfter: number;
  nodesBefore: number;
  nodesAfter: number;
}

const counts = () => ({
  stages: Konva.stages.length,
  canvases: document.querySelectorAll("canvas").length,
  nodes: document.getElementsByTagName("*").length,
});

export async function measureThumbnails(
  elements: ReadonlyMap<string, CanvasElement>,
  runs = 20,
): Promise<ThumbnailReport> {
  const before = counts();
  const times: number[] = [];
  let length = 0;
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    length = (await makeThumbnailDataUrl(elements))?.length ?? 0;
    times.push(performance.now() - start);
  }
  // Let React finish unmounting the last export stage.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const after = counts();
  const sorted = [...times].sort((a, b) => a - b);
  return {
    runs,
    medianMs: Math.round(sorted[Math.floor(sorted.length / 2)] ?? 0),
    maxMs: Math.round(sorted[sorted.length - 1] ?? 0),
    length,
    stagesBefore: before.stages,
    stagesAfter: after.stages,
    canvasesBefore: before.canvases,
    canvasesAfter: after.canvases,
    nodesBefore: before.nodes,
    nodesAfter: after.nodes,
  };
}
