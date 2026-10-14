import type { Metadata } from "next";
import { EditorLoader } from "../../components/editor/EditorLoader";

export const metadata: Metadata = {
  title: "Draw | Excalidraw Clone",
};

export default function DrawPage() {
  return <EditorLoader />;
}
