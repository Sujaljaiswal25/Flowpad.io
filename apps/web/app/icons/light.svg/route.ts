import { brandIconSvg } from "@/shared/brand-icons";

// The light-scheme favicon (U8), built once at build time from the token copies.
export const dynamic = "force-static";

export function GET() {
  return new Response(brandIconSvg("light"), {
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" },
  });
}
