import { migrateTestDatabase } from "./test-env.js";

/** Vitest globalSetup: runs once before all integration test files. */
export function setup(): void {
  migrateTestDatabase();
}
