import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The "@/" alias from tsconfig.json (Next.js reads it there; Vitest needs it here). Feature
// indexes re-export components, so tests that import one load .tsx files: compile JSX here
// because tsconfig.json keeps it as "preserve" for Next.js.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  oxc: {
    jsx: { runtime: "automatic" },
  },
});
