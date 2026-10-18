import type { Metadata } from "next";
import { CanvasPagePlaceholder } from "../../../../components/dashboard/CanvasPagePlaceholder";

export const metadata: Metadata = {
  title: "Canvas | Excalidraw Clone",
};

export default async function CanvasPage({ params }: PageProps<"/canvas/[id]">) {
  const { id } = await params;
  return <CanvasPagePlaceholder id={id} />;
}
