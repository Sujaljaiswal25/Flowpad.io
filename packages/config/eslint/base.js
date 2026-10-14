import js from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier";
import turboPlugin from "eslint-plugin-turbo";
import onlyWarn from "eslint-plugin-only-warn";
import tseslint from "typescript-eslint";

/**
 * A shared ESLint configuration for the repository.
 *
 * Parsing uses typescript-eslint, which resolves the TypeScript 6 pinned in this
 * package (typescript-eslint does not support TypeScript 7 yet). Builds and
 * typechecks still use TypeScript 7.
 *
 * @type {import("eslint").Linter.Config[]}
 * */
export const config = [
  // Flat config only lints .js files by default; opt TypeScript files in.
  { files: ["**/*.{js,mjs,cjs,ts,tsx}"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  eslintConfigPrettier,
  {
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      // CLAUDE.md: no default exports except Next.js pages and layouts.
      "no-restricted-exports": [
        "error",
        {
          restrictDefaultExports: { direct: true, named: true, defaultFrom: true, namedFrom: true },
        },
      ],
      // CLAUDE.md: never read process.env outside a config module.
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message: "Read environment variables only in a config module (src/config.ts).",
        },
      ],
    },
  },
  {
    // Tool config files must use default exports and may read process.env. App config
    // modules are allowed in the node and next presets.
    files: ["**/*.config.{js,mjs,cjs,ts}"],
    rules: {
      "no-restricted-exports": "off",
      "no-restricted-properties": "off",
    },
  },
  {
    plugins: {
      turbo: turboPlugin,
    },
    rules: {
      "turbo/no-undeclared-env-vars": "warn",
    },
  },
  {
    plugins: {
      onlyWarn,
    },
  },
  {
    ignores: ["dist/**"],
  },
];
