import { ImageResponse } from "next/og";
import { brandIconSvg } from "@/shared/brand-icons";

// The apple-touch-icon (U8): the light mark on a full-bleed tile, 180 px PNG, built at build
// time. Home-screen icons have no dark variant to pick from, so it is always light.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  const src = `data:image/svg+xml,${encodeURIComponent(brandIconSvg("light", { square: true }))}`;
  return new ImageResponse(
    // eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain img only
    <img src={src} width={180} height={180} alt="" />,
    size,
  );
}
