import { createElement, nextZIndex, recomputeBoundArrows } from "@repo/common";
import type { CanvasElement, Point } from "@repo/common";
import { DEFAULT_FONT_STACK } from "./fonts";
import type { MeasureText } from "./text-measure";

// Development-only stress scene (LLD 8.8, task 1.13): 1,000 mixed elements to measure pan,
// zoom and drag performance. Pure and seeded, so every run draws the same scene.

export const STRESS_LAYOUTS = {
  /** Mostly off-screen at 100%: culling matters. */
  spread: { width: 20_000, height: 20_000 },
  /** A few hundred on screen at 100%. */
  dense: { width: 3_000, height: 2_000 },
} as const;

export type StressLayout = keyof typeof STRESS_LAYOUTS;

export interface StressSceneOptions {
  layout: StressLayout;
  /** Scene point of the area's top-left. */
  origin: Point;
  measure: MeasureText;
  existing?: Iterable<CanvasElement>;
  count?: number;
  seed?: number;
}

/** Keeps every element (rotated ones too) inside the area. */
const INSET = 150;
const COLORS = ["#1e1e1e", "#e03131", "#2f9e44", "#1971c2", "#f08c00"];
const FILLS = ["transparent", "#ffc9c9", "#b2f2bb", "#a5d8ff", "#ffec99"];

/** mulberry32: a small seeded PRNG in [0, 1). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateStressScene(options: StressSceneOptions): CanvasElement[] {
  const { layout, origin, measure, existing = [], count = 1000, seed = 1 } = options;
  const { width, height } = STRESS_LAYOUTS[layout];
  const rand = random(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)] as T;
  const between = (min: number, max: number) => min + rand() * (max - min);
  const position = (w: number, h: number) => ({
    x: origin.x + INSET + rand() * (width - 2 * INSET - w),
    y: origin.y + INSET + rand() * (height - 2 * INSET - h),
  });

  let zIndex = nextZIndex(existing);
  const elements: CanvasElement[] = [];
  const shapes: string[] = [];
  const add = (element: CanvasElement) => {
    elements.push({ ...element, zIndex: zIndex++ });
    if (["rectangle", "ellipse", "diamond"].includes(element.type)) shapes.push(element.id);
  };

  for (let i = 0; i < count; i++) {
    const style = { strokeColor: pick(COLORS), strokeWidth: pick([1, 2, 4]) };
    const w = between(60, 200);
    const h = between(40, 120);
    const box = { ...position(w, h), width: w, height: h, ...style };
    switch (i % 10) {
      case 0:
      case 9:
        add(
          createElement({
            type: "rectangle",
            ...box,
            fillColor: pick(FILLS),
            roundness: pick([null, 12]),
          }),
        );
        break;
      case 1:
        add(createElement({ type: "ellipse", ...box, fillColor: pick(FILLS) }));
        break;
      case 2:
        add(createElement({ type: "diamond", ...box, fillColor: pick(FILLS) }));
        break;
      case 3:
        add(
          createElement({
            type: "rectangle",
            ...box,
            fillColor: pick(FILLS),
            angle: between(0, Math.PI * 2),
            text: `Box ${i}`,
            fontSize: 20,
            fontFamily: DEFAULT_FONT_STACK,
            textAlign: "center",
          }),
        );
        break;
      case 4:
        add(
          createElement({
            type: "line",
            ...box,
            points: [
              [0, h],
              [w / 2, 0],
              [w, h / 2],
            ],
          }),
        );
        break;
      case 5:
        add(
          createElement({
            type: "arrow",
            ...box,
            points: [
              [0, 0],
              [w, h],
            ],
            endArrowhead: "arrow",
          }),
        );
        break;
      case 6: {
        // Bound to the two latest shapes; recomputed onto their anchors below.
        const [from, to] = shapes.slice(-2);
        add(
          createElement({
            type: "arrow",
            ...box,
            points: [
              [0, 0],
              [w, h],
            ],
            endArrowhead: "arrow",
            ...(from && to
              ? {
                  startBinding: { elementId: from, anchor: [1, 0.5] as [number, number] },
                  endBinding: { elementId: to, anchor: [0, 0.5] as [number, number] },
                }
              : {}),
          }),
        );
        break;
      }
      case 7: {
        const text = `Note ${i}`;
        const size = measure({ text, fontSize: 20, fontFamily: DEFAULT_FONT_STACK });
        add(
          createElement({
            type: "text",
            ...position(size.width, size.height),
            width: size.width,
            height: size.height,
            strokeColor: style.strokeColor,
            text,
            fontSize: 20,
            fontFamily: DEFAULT_FONT_STACK,
          }),
        );
        break;
      }
      case 8: {
        const points: [number, number][] = Array.from({ length: 24 }, (_, k) => [
          (k / 23) * w,
          h / 2 + Math.sin(k / 3) * (h / 2),
        ]);
        add(createElement({ type: "freedraw", ...box, points }));
        break;
      }
    }
  }

  // Put bound arrow ends on their anchors (what commit would do).
  const byId = new Map(elements.map((el) => [el.id, el]));
  for (const arrow of recomputeBoundArrows(byId, byId.keys())) byId.set(arrow.id, arrow);
  return elements.map((el) => byId.get(el.id) as CanvasElement);
}
