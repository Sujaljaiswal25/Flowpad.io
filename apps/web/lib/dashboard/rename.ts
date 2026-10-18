import { canvasTitleSchema } from "@repo/common";

// Inline rename on a dashboard card: Enter saves, blur saves if the title is valid and
// changed, Escape cancels. Only the first event counts, so the blur that follows Escape or
// Enter (the input closes and loses focus) never saves a second time.

export type RenameEvent = "enter" | "blur" | "escape";

export type RenameDecision =
  { kind: "save"; title: string } | { kind: "cancel" } | { kind: "ignore" };

export function createRenameSession(original: string) {
  let done = false;
  return {
    finish(event: RenameEvent, draft: string): RenameDecision {
      if (done) return { kind: "ignore" };
      done = true;
      if (event === "escape") return { kind: "cancel" };
      // Empty or too long reverts to the old title.
      const parsed = canvasTitleSchema.safeParse(draft);
      if (!parsed.success || parsed.data === original) return { kind: "cancel" };
      return { kind: "save", title: parsed.data };
    },
  };
}
