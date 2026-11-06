import { defineConfig } from "vitest/config";

// Unit tests only (tests/unit). Integration tests (tests/integration, *.int.test.ts) need
// PostgreSQL and run with vitest.integration.config.ts (pnpm test:integration).
export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
  },
});
