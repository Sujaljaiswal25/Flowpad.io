import { configDefaults, defineConfig } from "vitest/config";

// Unit tests only. Integration tests (*.int.test.ts) need PostgreSQL and run with
// vitest.integration.config.ts (pnpm test:integration).
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "**/*.int.test.ts"],
  },
});
