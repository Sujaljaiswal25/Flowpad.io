import { afterAll, beforeAll } from "vitest";
import { integrationPrisma, integrationDatabaseUrl } from "./context.js";
import { resetDatabase } from "./test-database.js";

// Vitest setupFiles: runs in every integration test file. Files run one at a time.
beforeAll(() => resetDatabase(integrationPrisma, integrationDatabaseUrl));
afterAll(() => integrationPrisma.$disconnect());
