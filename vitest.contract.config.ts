import { defineConfig } from "vitest/config";

// The shared contract scenarios against a Prism mock; needs `bun run build` first.
export default defineConfig({
  test: {
    include: ["test/contract/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 90_000,
  },
});
