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

/** Tools shown in the toolbar, in order. Image comes in a later task. */
export const TOOLBAR_TOOLS = [
  "selection",
  "hand",
  "rectangle",
  "diamond",
  "ellipse",
  "arrow",
  "line",
  "freedraw",
  "text",
  "eraser",
] as const satisfies readonly Tool[];

/** The only tools a VIEWER can pick (read-only, PRD COL-2): select and pan. */
export const VIEWER_TOOLS = ["selection", "hand"] as const satisfies readonly Tool[];

export function isViewerTool(tool: Tool): boolean {
  return (VIEWER_TOOLS as readonly Tool[]).includes(tool);
}
