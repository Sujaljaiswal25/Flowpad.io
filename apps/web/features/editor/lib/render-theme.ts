import { createContext, useContext } from "react";
import type { ResolvedTheme } from "@/shared/ui/lib/theme-cookie";

/**
 * The theme the canvas is DRAWN in (rule U3). Canvas provides the user's resolved theme;
 * export renders (ExportStage, so PNG and thumbnails) provide "light". Layers read it here
 * and pass it to element nodes as a prop, so the memo comparison sees it. Renderers never
 * read the DOM or the cookie.
 */
export const RenderThemeContext = createContext<ResolvedTheme>("light");

export function useRenderTheme(): ResolvedTheme {
  return useContext(RenderThemeContext);
}
