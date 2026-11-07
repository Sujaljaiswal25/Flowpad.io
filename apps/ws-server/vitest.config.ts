import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests (tests/unit) and the convergence harness's own unit tests (convergence/*.test.ts).
// The convergence run itself is pnpm test:convergence.
export default defineConfig({
  resolve: {
    // convergence/ tests run web sources that use the web "@/" alias (as tsconfig.json paths).
    alias: [{ find: /^@\//, replacement: fileURLToPath(new URL("../web/", import.meta.url)) }],
  },
  test: {
    include: ["tests/unit/**/*.test.ts", "convergence/**/*.test.ts"],
  },
});
