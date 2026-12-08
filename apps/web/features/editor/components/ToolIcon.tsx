import type { Tool } from "../store/tools";

// Small inline SVG icons for the toolbar (no icon library). 20x20, stroke = currentColor.

const PATHS: Partial<Record<Tool, React.ReactNode>> = {
  selection: <path d="M5 3l10 6.5-4.5 1.2L13 16l-2 1-2.6-5.2L5 15z" />,
  hand: (
    <path d="M7 10V5a1.2 1.2 0 0 1 2.4 0v4M9.4 9V3.8a1.2 1.2 0 0 1 2.4 0V9m0-.5V4.8a1.2 1.2 0 0 1 2.4 0V10m0-3.5a1.2 1.2 0 0 1 2.4 0V12a5 5 0 0 1-5 5h-1a5 5 0 0 1-4-2l-2.4-3.4a1.2 1.2 0 0 1 2-1.4L7 12" />
  ),
  rectangle: <rect x="3.5" y="5" width="13" height="10" rx="1.5" />,
  diamond: <path d="M10 2.8 17.2 10 10 17.2 2.8 10z" />,
  ellipse: <ellipse cx="10" cy="10" rx="7.2" ry="5.4" />,
  arrow: <path d="M4 16 16 4m0 0H9m7 0v7" />,
  line: <path d="M4 16 16 4" />,
  freedraw: (
    <path d="M3.5 14.5c2-3.5 3.5-5 4.8-4.4 1.6.8-1 4.4.8 4.9 1.6.5 3.2-4.9 5-5.6 1.2-.5 1.8.8 2.4 1.6" />
  ),
  text: <path d="M4.5 5V3.8h11V5M10 3.8v12.4m-2.4 0h4.8" />,
  eraser: (
    <path d="M8 16.5h8.5M3.9 12.6l7.6-7.6a1.6 1.6 0 0 1 2.3 0l2.2 2.2a1.6 1.6 0 0 1 0 2.3L9.8 15.7a2.6 2.6 0 0 1-3.6 0l-2.3-2.3a.6.6 0 0 1 0-.8zM7.6 8.9l4.5 4.5" />
  ),
  // A pointer pen with light rays at its tip.
  laser: (
    <>
      <path d="M9.1 9.1 3.1 15.1a1.3 1.3 0 0 0 1.8 1.8l6-6z" />
      <circle cx="12.4" cy="7.6" r="1.5" />
      <path d="M12.4 2.8v1.4M17.2 7.6h-1.4M15.8 4.2l-1 1M9 4.2l1 1M15.8 11l-1-1" />
    </>
  ),
};

export function ToolIcon({ tool }: { tool: Tool }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[tool]}
    </svg>
  );
}
