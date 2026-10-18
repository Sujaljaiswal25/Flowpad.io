import type { Metadata } from "next";
import { CanvasEditorPage } from "../../../../components/canvas/CanvasEditorPage";

export const metadata: Metadata = {
  title: "Canvas | Excalidraw Clone",
};

export default async function CanvasPage({ params }: PageProps<"/canvas/[id]">) {
  const { id } = await params;
  return <CanvasEditorPage canvasId={id} />;
}
