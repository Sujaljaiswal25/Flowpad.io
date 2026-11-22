import nextEnv from "@next/env";

// Load the root .env (Next.js only looks in apps/web by default). Only NEXT_PUBLIC_*
// variables reach the browser; see shared/config.ts. forceReload is required: Next.js has
// already called loadEnvConfig for apps/web, and without it this call returns that cache.
nextEnv.loadEnvConfig("../../", false, console, true);

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The dev-only Next.js badge defaults to bottom-left, on top of the zoom controls.
  devIndicators: { position: "bottom-right" },
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: "https://flowpad-io-2.onrender.com/api/v1/:path*",
      },
    ];
  },
};

export default nextConfig;
