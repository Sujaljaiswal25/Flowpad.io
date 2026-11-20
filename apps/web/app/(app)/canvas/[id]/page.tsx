import type { Metadata, Viewport } from "next";
import { CanvasEditorPage } from "@/features/collaboration/components/CanvasEditorPage";

export const metadata: Metadata = {
  title: "Canvas",
};

// See app/draw/page.tsx: only the editor routes use viewport-fit=cover.
export const viewport: Viewport = { viewportFit: "cover" };

export default async function CanvasPage({ params }: PageProps<"/canvas/[id]">) {
  const { id } = await params;
  return <CanvasEditorPage canvasId={id} />;
}
