import type { PrismaClient } from "@repo/db";

// Integration tests wipe their database. These guards make sure that is never the dev
// database (docker-compose: dev "excalidraw" on 5434, test "excalidraw_test" on 5435).

const DEV_DATABASE_PORT = "5434";

/** Throws unless the URL names a database ending in `_test`, not on the dev port. */
export function assertTestDatabaseUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("TEST_DATABASE_URL is not a valid URL.");
  }
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!name.endsWith("_test") || parsed.port === DEV_DATABASE_PORT) {
    // Name and port only: never print the credentials.
    throw new Error(
      `Refusing to use database "${name}" on port ${parsed.port || "5432"}: integration ` +
        `tests only run against a test database (name ending in _test, not port ${DEV_DATABASE_PORT}).`,
    );
  }
}

/** Empties every table. Each integration test file starts from here. */
export async function resetDatabase(prisma: PrismaClient, url: string): Promise<void> {
  assertTestDatabaseUrl(url);
  // Everything references User directly or through Canvas, so CASCADE empties it all.
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "User" CASCADE');
}
