// The only file in web (besides lib/config.ts) that reads process.env, and only NODE_ENV,
// which Next.js inlines at build time. Used to show development-only tools.
export const IS_DEV = process.env.NODE_ENV === "development";
