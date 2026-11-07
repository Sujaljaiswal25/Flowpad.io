import { describe, expect, it } from "vitest";
import { tensionPath, tensionSegments } from "./tension-path.js";
import type { TensionSegment } from "./tension-path.js";

type LocalPoint = readonly [number, number];
type P = { x: number; y: number };

/** Point at `t` on a segment that starts at `from`. */
function sample(from: P, segment: TensionSegment, t: number): P {
  const u = 1 - t;
  if (segment.kind === "Q") {
    const { cp, to } = segment;
    return {
      x: u * u * from.x + 2 * u * t * cp.x + t * t * to.x,
      y: u * u * from.y + 2 * u * t * cp.y + t * t * to.y,
    };
  }
  const { cp1, cp2, to } = segment;
  return {
    x: u ** 3 * from.x + 3 * u * u * t * cp1.x + 3 * u * t * t * cp2.x + t ** 3 * to.x,
    y: u ** 3 * from.y + 3 * u * u * t * cp1.y + 3 * u * t * t * cp2.y + t ** 3 * to.y,
  };
}

const close = (a: P | undefined, b: P) => {
  expect(a?.x).toBeCloseTo(b.x, 9);
  expect(a?.y).toBeCloseTo(b.y, 9);
};

describe("tensionSegments (Konva Line, tension 0.4)", () => {
  it("three points: two quadratics with Konva's control points", () => {
    // d01 = d12, so fa = fb = 0.2; controls at (10 ± 0.2 * 20, 10) = (6, 10) and (14, 10).
    const segments = tensionSegments(
      [
        [0, 0],
        [10, 10],
        [20, 0],
      ],
      0.4,
    );
    expect(segments).toEqual([
      { kind: "Q", cp: { x: 6, y: 10 }, to: { x: 10, y: 10 } },
      { kind: "Q", cp: { x: 14, y: 10 }, to: { x: 20, y: 0 } },
    ]);
    close(sample({ x: 0, y: 0 }, segments[0] as TensionSegment, 0.5), { x: 5.5, y: 7.5 });
    close(sample({ x: 10, y: 10 }, segments[1] as TensionSegment, 0.5), { x: 14.5, y: 7.5 });
  });

  it("more points: quadratic, cubics, quadratic, through every input point", () => {
    const points: LocalPoint[] = [
      [0, 0],
      [10, 0],
      [25, 10],
      [30, 30],
      [50, 35],
    ];
    const segments = tensionSegments(points, 0.4);
    expect(segments.map((s) => s.kind)).toEqual(["Q", "C", "C", "Q"]);
    // Each segment ends on the next input point (t = 1), and starts where the last ended.
    segments.forEach((segment, i) => {
      const [x, y] = points[i + 1] as LocalPoint;
      close(segment.to, { x, y });
    });
    // Sampled midpoint of the first cubic (10,0) -> (25,10), from Konva's formula:
    // d01 = 10, d12 = √325, controls of point 1 and point 2.
    const d01 = 10;
    const d12 = Math.hypot(15, 10);
    const d23 = Math.hypot(5, 20);
    const cp1 = {
      x: 10 + ((0.4 * d12) / (d01 + d12)) * 25,
      y: 0 + ((0.4 * d12) / (d01 + d12)) * 10,
    };
    const cp2 = {
      x: 25 - ((0.4 * d12) / (d12 + d23)) * 20,
      y: 10 - ((0.4 * d12) / (d12 + d23)) * 30,
    };
    const c = segments[1] as Extract<TensionSegment, { kind: "C" }>;
    close(c.cp1, cp1);
    close(c.cp2, cp2);
    const mid = sample({ x: 10, y: 0 }, c, 0.5);
    close(mid, {
      x: 0.125 * 10 + 0.375 * cp1.x + 0.375 * cp2.x + 0.125 * 25,
      y: 0.125 * 0 + 0.375 * cp1.y + 0.375 * cp2.y + 0.125 * 10,
    });
  });

  it("is smooth at every joint (incoming and outgoing controls are collinear with it)", () => {
    const points: LocalPoint[] = [
      [0, 0],
      [10, 5],
      [20, -5],
      [35, 0],
    ];
    const segments = tensionSegments(points, 0.4);
    for (let i = 0; i < segments.length - 1; i++) {
      const a = segments[i] as TensionSegment;
      const b = segments[i + 1] as TensionSegment;
      const before = a.kind === "Q" ? a.cp : a.cp2;
      const after = b.kind === "Q" ? b.cp : b.cp1;
      const j = a.to;
      const cross = (j.x - before.x) * (after.y - j.y) - (j.y - before.y) * (after.x - j.x);
      expect(Math.abs(cross)).toBeLessThan(1e-9);
    }
  });

  it("repeated points do not produce NaN", () => {
    const segments = tensionSegments(
      [
        [0, 0],
        [0, 0],
        [0, 0],
        [5, 5],
      ],
      0.4,
    );
    expect(JSON.stringify(segments)).not.toContain("null");
  });
});

describe("tensionPath", () => {
  it("is a straight line for fewer than 3 points (Konva draws no curve)", () => {
    expect(
      tensionPath(
        [
          [0, 0],
          [10, 5],
        ],
        0.4,
      ),
    ).toBe("M0 0 L10 5");
    expect(tensionPath([[3, 4]], 0.4)).toBe("M3 4");
    expect(tensionPath([], 0.4)).toBe("");
  });

  it("writes the segments as Q and C commands", () => {
    expect(
      tensionPath(
        [
          [0, 0],
          [10, 10],
          [20, 0],
        ],
        0.4,
      ),
    ).toBe("M0 0 Q6 10 10 10 Q14 10 20 0");
  });
});
