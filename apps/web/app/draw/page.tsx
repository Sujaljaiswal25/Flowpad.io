import type { Metadata } from "next";
import { AiSignInHint } from "../../components/editor/AiSignInHint";
import { EditorLoader } from "../../components/editor/EditorLoader";

export const metadata: Metadata = {
  title: "Draw | Excalidraw Clone",
};

export default function DrawPage() {
  return <EditorLoader header={<AiSignInHint />} />;
}
