import nextEnv from "@next/env";

// Load the root .env (Next.js only looks in apps/web by default). Only NEXT_PUBLIC_*
// variables reach the browser; see lib/config.ts.
nextEnv.loadEnvConfig("../../");

/** @type {import('next').NextConfig} */
const nextConfig = {};

export default nextConfig;
