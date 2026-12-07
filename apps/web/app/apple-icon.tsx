import { ImageResponse } from "next/og";
import { BRAND_ICON_COLORS } from "@/shared/brand-icons";

// The apple-touch-icon (U8): the light mark on a full-bleed tile, 180 px PNG, built at build
// time. Home-screen icons have no dark variant to pick from, so it is always light. Same
// geometry as brandIconSvg (shared/brand-icons.ts), drawn as inline SVG: no <img>, so no
// lint rule depends on how the platform spells this file's path.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  const { tile, mark } = BRAND_ICON_COLORS.light;
  const line = { fill: "none", stroke: mark, strokeWidth: 1.6 };
  return new ImageResponse(
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={180} height={180}>
      <rect width="24" height="24" fill={tile} />
      <rect x="5" y="5.5" width="6" height="5" rx="1.5" {...line} />
      <rect x="13" y="13.5" width="6" height="5" rx="1.5" {...line} />
      <path d="M8 10.5v5.5h5" {...line} strokeLinecap="round" strokeLinejoin="round" />
    </svg>,
    size,
  );
}
