import { nodeConfig } from "@repo/config/eslint/node";

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...nodeConfig,
  {
    // The integration tests' config module (TEST_DATABASE_URL).
    files: ["src/test/integration/test-env.ts"],
    rules: {
      "no-restricted-properties": "off",
    },
  },
];
