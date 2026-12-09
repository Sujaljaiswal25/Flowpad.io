import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";

// Load the root .env (Next.js only looks in apps/web by default). Only NEXT_PUBLIC_*
// variables reach the browser; see shared/config.ts. forceReload is required: Next.js has
// already called loadEnvConfig for apps/web, and without it this call returns that cache.
nextEnv.loadEnvConfig("../../", false, console, true);

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The dev-only Next.js badge defaults to bottom-left, on top of the zoom controls.
  devIndicators: { position: "bottom-right" },
  // A self-contained server in .next/standalone (apps/web/server.js) with only the files it
  // needs: the Docker image runs it (Dockerfile, deploy/README.md). Traced from the monorepo
  // root so the workspace packages are included.
  output: "standalone",
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
};

export default nextConfig;
