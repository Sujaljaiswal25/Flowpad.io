import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UiGallery } from "@/features/devtools/components/UiGallery";
import { IS_DEV } from "@/shared/env-mode";

export const metadata: Metadata = { title: "UI gallery", robots: { index: false } };

/** Development-only gallery of the shared UI primitives (LLD 7.4). 404 in production. */
export default function UiGalleryPage() {
  if (!IS_DEV) notFound();
  return <UiGallery />;
}
