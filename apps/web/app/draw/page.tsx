import type { Metadata, Viewport } from "next";
import { AiSignInHint } from "@/features/ai/components/AiSignInHint";
import { EditorLoader } from "@/features/workspace/EditorLoader";

export const metadata: Metadata = {
  title: "Draw",
};

// The editor draws under the notch and keeps its controls clear with env(safe-area-inset-*)
// (Editor.module.css). Only the editor routes ask for it: other pages have no insets.
export const viewport: Viewport = { viewportFit: "cover" };

export default function DrawPage() {
  return <EditorLoader header={<AiSignInHint />} />;
}
