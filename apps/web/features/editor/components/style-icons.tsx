// Small icons for the style panel controls (decorative: the controls carry the names).

export function LineIcon({ width, dash = "solid" }: { width: number; dash?: string }) {
  const dasharray = dash === "dashed" ? "5 3" : dash === "dotted" ? "1 3" : undefined;
  return (
    <svg width="24" height="16" viewBox="0 0 24 16" aria-hidden="true">
      <line
        x1="3"
        y1="8"
        x2="21"
        y2="8"
        stroke="currentColor"
        strokeWidth={width}
        strokeDasharray={dasharray}
        strokeLinecap="round"
      />
    </svg>
  );
}

export function AlignIcon({ align }: { align: "left" | "center" | "right" }) {
  const lines = [16, 10, 14];
  const x = (w: number) => (align === "left" ? 4 : align === "right" ? 20 - w : 12 - w / 2);
  return (
    <svg width="24" height="16" viewBox="0 0 24 16" aria-hidden="true">
      {lines.map((w, i) => (
        <line
          key={i}
          x1={x(w)}
          x2={x(w) + w}
          y1={3 + i * 5}
          y2={3 + i * 5}
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}

const CORNER_RADIUS = { sharp: 0, rounded: 3, pill: 6 } as const;

/** A box with the corner choice: sharp, slightly rounded, or a pill. */
export function CornerIcon({ corner }: { corner: "sharp" | "rounded" | "pill" }) {
  return (
    <svg width="24" height="16" viewBox="0 0 24 16" aria-hidden="true">
      <rect
        x="3"
        y="2"
        width="18"
        height="12"
        rx={CORNER_RADIUS[corner]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

/**
 * A short line with the head shape at one end: none, an open chevron (arrow) or a filled
 * triangle. `side` "start" mirrors it so the head sits on the left.
 */
export function ArrowheadIcon({
  head,
  side,
}: {
  head: "none" | "arrow" | "triangle";
  side: "start" | "end";
}) {
  return (
    <svg width="24" height="16" viewBox="0 0 24 16" aria-hidden="true">
      <g transform={side === "start" ? "translate(24 0) scale(-1 1)" : undefined}>
        <line
          x1="3"
          y1="8"
          x2={head === "triangle" ? 15 : 20}
          y2="8"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        {head === "arrow" && (
          <polyline
            points="15,3.5 20.5,8 15,12.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {head === "triangle" && (
          <polygon
            points="14,3.5 21,8 14,12.5"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinejoin="round"
          />
        )}
      </g>
    </svg>
  );
}
