import { readdirSync } from "node:fs";
import { nodeConfig } from "@repo/config/eslint/node";

const FEATURES = readdirSync(new URL("./src/features/", import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const restrictImports = (regex, message) => ({
  "no-restricted-imports": ["error", { patterns: [{ regex, message }] }],
});

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...nodeConfig,
  {
    // The integration tests' config module (TEST_DATABASE_URL).
    files: ["tests/fixtures/integration/test-env.ts"],
    rules: {
      "no-restricted-properties": "off",
    },
  },
  {
    // Platform code is shared by every feature, so it never depends on one (tests included).
    files: ["src/platform/**/*.ts", "tests/*/platform/**/*.ts"],
    rules: restrictImports("(^|/)features/", "platform/ must not import from features/."),
  },
  {
    // Features import platform/, never another feature.
    files: ["src/features/**/*.ts"],
    rules: restrictImports(
      "^\\.\\./(?!\\.\\./)|(^|/)features/",
      "A feature must not import another feature; move shared code to platform/.",
    ),
  },
  // A feature's tests (tests/unit/features/<name>, tests/integration/features/<name>) import
  // src/platform, tests/fixtures and their own src/features/<name>, never another feature.
  ...FEATURES.map((feature) => ({
    files: [`tests/*/features/${feature}/**/*.ts`],
    rules: restrictImports(
      `^\\.\\./(?!\\.\\./)|(^|/)features/(?!${feature}/)`,
      "A feature's tests must not import another feature; move shared code to platform/.",
    ),
  })),
];
