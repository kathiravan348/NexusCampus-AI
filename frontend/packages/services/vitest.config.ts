import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    // Above the 10 s wait limit, so a slow wait fails with its own message (NEX-536).
    testTimeout: 20_000,
  },
});
