import type { Metadata } from "next";
import { JoinPage } from "@/features/collaboration/components/JoinPage";

// The URL holds the share token: no Referer from this page (the proxy also sends the
// Referrer-Policy header), and JoinPage removes the token from the URL at once.
export const metadata: Metadata = {
  title: "Join canvas | Excalidraw Clone",
  referrer: "no-referrer",
};

export default async function JoinTokenPage({ params }: PageProps<"/join/[token]">) {
  const { token } = await params;
  return <JoinPage token={token} />;
}
