import { defineConfig } from "vitest/config";

// The kit's own tests and the example's. The pages (example/, tests/parts/) have their build in their own folder, as every panel has.
export default defineConfig({
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  test: { include: ["tests/**/*.test.{ts,tsx}", "example/tests/**/*.test.{ts,tsx}"], environment: "node", testTimeout: 120_000 },
});
