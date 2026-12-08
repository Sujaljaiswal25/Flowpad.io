import { nodeConfig } from "@repo/config/eslint/node";

// Lints repo-level files such as scripts/. Each app and package has its own
// eslint.config.js, which ESLint uses for files inside it.

/** @type {import("eslint").Linter.Config[]} */
export default nodeConfig;
