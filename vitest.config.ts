import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // "server-only" throws when imported outside a React Server Component
      // bundle; in tests we just want it to be a no-op.
      "server-only": path.resolve(__dirname, "src/lib/import/__tests__/server-only-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Reading the example PDFs (and decoding their photos) takes a few seconds.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
