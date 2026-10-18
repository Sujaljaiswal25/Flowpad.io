import { defineConfig } from "vitest/config";

// Integration tests against the test database (docker compose service postgres-test, or
// TEST_DATABASE_URL). Files share one database, so they run one at a time; each file
// starts from an empty database (src/test/integration/setup.ts).
export default defineConfig({
  test: {
    include: ["src/**/*.int.test.ts"],
    globalSetup: ["src/test/integration/global-setup.ts"],
    setupFiles: ["src/test/integration/setup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
