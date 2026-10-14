// Every editor tool, in toolbar order. The single source for tool names (LLD 8.5).
export const TOOLS = [
  "selection",
  "hand",
  "rectangle",
  "diamond",
  "ellipse",
  "arrow",
  "line",
  "freedraw",
  "text",
  "image",
  "eraser",
] as const;

export type Tool = (typeof TOOLS)[number];

export const DEFAULT_TOOL: Tool = "selection";
