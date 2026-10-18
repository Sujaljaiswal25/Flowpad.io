import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assertTestDatabaseUrl } from "./test-database.js";

// The integration tests' config module: the only test file that reads process.env.

const DEFAULT_TEST_DATABASE_URL = "postgresql://postgres:postgres@localhost:5435/excalidraw_test";

/** TEST_DATABASE_URL (default: the docker-compose postgres-test service), guarded. */
export function testDatabaseUrl(): string {
  const url = process.env["TEST_DATABASE_URL"] || DEFAULT_TEST_DATABASE_URL;
  assertTestDatabaseUrl(url);
  return url;
}

/**
 * Applies the Prisma migrations to the test database (prisma migrate deploy). Runs the
 * Prisma CLI with this Node binary and no shell, so paths with spaces are passed as
 * arguments, never parsed by cmd.exe or sh.
 */
export function migrateTestDatabase(): void {
  const url = testDatabaseUrl();
  const dbPackage = fileURLToPath(new URL("../../../../../packages/db/", import.meta.url));
  const prismaCli = fileURLToPath(
    new URL("../../../../../packages/db/node_modules/prisma/build/index.js", import.meta.url),
  );
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    cwd: dbPackage,
    env: { ...process.env, DATABASE_URL: url },
    stdio: ["ignore", "ignore", "inherit"],
  });
}
