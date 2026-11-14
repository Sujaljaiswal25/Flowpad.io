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
