// Times elementsToSvg on the dense 1,000-element stress scene (task 2.3, target well under
// 1 s). Development only; uses the fake measurement (the real export adds Konva measuring,
// timed in the browser check). Run from apps/web: npx tsx scripts/measure-svg.ts
import { elementsToSvg, fakeFontMetrics, fakeMeasure, fakeWrapText } from "@repo/common";
import { generateStressScene } from "../lib/canvas/stress-scene";

const scene = generateStressScene({
  layout: "dense",
  origin: { x: 0, y: 0 },
  measure: fakeMeasure,
});
const deps = { measureText: fakeMeasure, wrapText: fakeWrapText, fontMetrics: fakeFontMetrics };
const options = { padding: 16, background: "#ffffff", scale: 1 };

// Warm up, then take the median of 20 runs (renderBounds caches per element object, so each
// run gets fresh copies, as after an edit).
elementsToSvg(scene, options, deps);
const times: number[] = [];
let size = 0;
for (let i = 0; i < 20; i++) {
  const copies = scene.map((el) => ({ ...el }));
  const start = performance.now();
  size = elementsToSvg(copies, options, deps).length;
  times.push(performance.now() - start);
}
times.sort((a, b) => a - b);
console.log(`elements  ${scene.length}`);
console.log(
  `median    ${times[10]?.toFixed(1)} ms   (min ${times[0]?.toFixed(1)}, max ${times[19]?.toFixed(1)})`,
);
console.log(`output    ${(size / 1024).toFixed(0)} KB`);
