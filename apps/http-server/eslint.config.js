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
  {
    // Platform code is shared by every feature, so it never depends on one.
    files: ["src/platform/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { regex: "(^|/)features/", message: "platform/ must not import from features/." },
          ],
        },
      ],
    },
  },
  {
    // Features (tests included) import platform/ and test/, never another feature.
    files: ["src/features/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^\\.\\./(?!\\.\\./)|(^|/)features/",
              message: "A feature must not import another feature; move shared code to platform/.",
            },
          ],
        },
      ],
    },
  },
];
