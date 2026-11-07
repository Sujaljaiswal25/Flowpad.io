import type { Metadata } from "next";
import { AiSignInHint } from "@/features/ai/components/AiSignInHint";
import { EditorLoader } from "@/features/workspace/EditorLoader";

export const metadata: Metadata = {
  title: "Draw | Excalidraw Clone",
};

export default function DrawPage() {
  return <EditorLoader header={<AiSignInHint />} />;
}
