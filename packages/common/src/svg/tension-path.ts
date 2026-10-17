// Konva Line `tension` (freedraw, LLD 8.4) reproduced for SVG. This is the same math as
// Konva 10.8 `getControlPoints` / `expandPoints` and Line#_sceneFunc for an open line: a
// quadratic to the second point, cubics between inner points, a quadratic to the last
// point. Konva draws a plain polyline when there are fewer than 3 points.

type LocalPoint = readonly [number, number];
type P = { x: number; y: number };

export type TensionSegment = { kind: "Q"; cp: P; to: P } | { kind: "C"; cp1: P; cp2: P; to: P };

/** Konva's control points around p1 (the one before it, then the one after it). */
function controlPoints(p0: LocalPoint, p1: LocalPoint, p2: LocalPoint, t: number): [P, P] {
  const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
  const sum = d01 + d12;
  if (sum === 0)
    return [
      { x: p1[0], y: p1[1] },
      { x: p1[0], y: p1[1] },
    ];
  const fa = (t * d01) / sum;
  const fb = (t * d12) / sum;
  return [
    { x: p1[0] - fa * (p2[0] - p0[0]), y: p1[1] - fa * (p2[1] - p0[1]) },
    { x: p1[0] + fb * (p2[0] - p0[0]), y: p1[1] + fb * (p2[1] - p0[1]) },
  ];
}

/** The curve segments Konva draws for an open line with tension (3 or more points). */
export function tensionSegments(points: readonly LocalPoint[], tension: number): TensionSegment[] {
  if (points.length < 3) return [];
  const controls: [P, P][] = [];
  for (let i = 1; i < points.length - 1; i++) {
    controls.push(
      controlPoints(
        points[i - 1] as LocalPoint,
        points[i] as LocalPoint,
        points[i + 1] as LocalPoint,
        tension,
      ),
    );
  }
  const at = (i: number): P => {
    const [x, y] = points[i] as LocalPoint;
    return { x, y };
  };
  const segments: TensionSegment[] = [{ kind: "Q", cp: (controls[0] as [P, P])[0], to: at(1) }];
  for (let i = 1; i < controls.length; i++) {
    segments.push({
      kind: "C",
      cp1: (controls[i - 1] as [P, P])[1],
      cp2: (controls[i] as [P, P])[0],
      to: at(i + 1),
    });
  }
  segments.push({
    kind: "Q",
    cp: (controls[controls.length - 1] as [P, P])[1],
    to: at(points.length - 1),
  });
  return segments;
}

const num = (n: number) => {
  const r = Math.round(n * 1000) / 1000;
  return String(Object.is(r, -0) ? 0 : r);
};
const pt = (p: P) => `${num(p.x)} ${num(p.y)}`;

/** SVG path data for a line drawn like Konva's Line with `tension`. */
export function tensionPath(points: readonly LocalPoint[], tension: number): string {
  const first = points[0];
  if (!first) return "";
  const start = `M${num(first[0])} ${num(first[1])}`;
  if (points.length < 3 || tension === 0) {
    return [start, ...points.slice(1).map(([x, y]) => `L${num(x)} ${num(y)}`)].join(" ");
  }
  const curves = tensionSegments(points, tension).map((s) =>
    s.kind === "Q" ? `Q${pt(s.cp)} ${pt(s.to)}` : `C${pt(s.cp1)} ${pt(s.cp2)} ${pt(s.to)}`,
  );
  return [start, ...curves].join(" ");
}
