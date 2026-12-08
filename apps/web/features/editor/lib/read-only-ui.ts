import type { Role } from "@repo/common";
import { TOOLBAR_TOOLS, isViewerTool } from "../store/tools";
import type { Tool } from "../store/tools";
import { isDrawTool } from "./draw-tool";

// What the read-only (VIEWER) UI shows (PRD COL-2, task 4.4). The store refuses every edit
// anyway; these keep the UI from offering one.

/**
 * The role to show. The page's first GET is only a placeholder until the store has the role
 * from the server (room_state, then role_changed), which always wins.
 */
export function effectiveRole(pageRole: Role, liveRole: Role | null): Role {
  return liveRole ?? pageRole;
}

/** Toolbar buttons: a viewer gets only select, hand and laser (the others are not rendered). */
export function toolbarTools(canEdit: boolean): readonly Tool[] {
  return canEdit ? TOOLBAR_TOOLS : TOOLBAR_TOOLS.filter(isViewerTool);
}

/** The Transformer or endpoint handles: never for a viewer (outline only). */
export function handlesShown(input: {
  tool: Tool;
  moving: boolean;
  editingText: boolean;
  selectedCount: number;
  canEdit: boolean;
}): boolean {
  return (
    input.canEdit &&
    input.tool === "selection" &&
    !input.moving &&
    !input.editingText &&
    input.selectedCount > 0
  );
}

export interface CursorInput {
  tool: Tool;
  canEdit: boolean;
  panning: boolean;
  spaceHeld: boolean;
  moving: boolean;
  duplicating: boolean;
  hovering: boolean;
  altHeld: boolean;
}

/**
 * The canvas CSS cursor. A viewer only ever sees default, the pan cursors or the laser
 * pointer's crosshair (the laser changes nothing, so viewers have it too).
 */
export function canvasCursor(input: CursorInput): string {
  const { tool, canEdit } = input;
  if (input.panning) return "grabbing";
  if (input.spaceHeld || tool === "hand") return "grab";
  if (tool === "laser") return "crosshair";
  if (!canEdit) return "default";
  if (isDrawTool(tool) || tool === "eraser") return "crosshair";
  if (tool === "text") return "text";
  if (input.duplicating || (input.hovering && input.altHeld)) return "copy";
  if (input.moving || input.hovering) return "move";
  return "default";
}
