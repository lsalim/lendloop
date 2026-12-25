import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Closer to the Convex runtime than Node.
    environment: "edge-runtime",
    include: ["convex/**/*.test.ts"],
  },
});
