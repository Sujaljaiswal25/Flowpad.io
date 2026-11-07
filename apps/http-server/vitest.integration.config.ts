import { defineConfig } from "vitest/config";

// Integration tests against the test database (docker compose service postgres-test, or
// TEST_DATABASE_URL). Files share one database, so they run one at a time; each file
// starts from an empty database (tests/fixtures/integration/setup.ts).
export default defineConfig({
  test: {
    include: ["tests/integration/**/*.int.test.ts"],
    globalSetup: ["tests/fixtures/integration/global-setup.ts"],
    setupFiles: ["tests/fixtures/integration/setup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
