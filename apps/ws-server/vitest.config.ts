import { defineConfig } from "vitest/config";

// Unit tests (tests/unit) and the convergence harness's own unit tests (convergence/*.test.ts).
// The convergence run itself is pnpm test:convergence.
export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts", "convergence/**/*.test.ts"],
  },
});
