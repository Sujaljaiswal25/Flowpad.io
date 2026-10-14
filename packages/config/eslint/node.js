import globals from "globals";
import { config as baseConfig } from "./base.js";

/**
 * ESLint configuration for Node.js apps (http-server, ws-server).
 *
 * @type {import("eslint").Linter.Config[]}
 * */
export const nodeConfig = [
  ...baseConfig,
  {
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    // The app's config module is the only place that reads process.env.
    files: ["src/config.ts"],
    rules: {
      "no-restricted-properties": "off",
    },
  },
];
