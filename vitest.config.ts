import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@ambient/core": fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
      "@ambient/storage": fileURLToPath(new URL("./packages/storage/src/index.ts", import.meta.url)),
      "@ambient/plane": fileURLToPath(new URL("./packages/plane/src/index.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: [
      "packages/*/src/**/*.test.ts",
      "packages/*/src/**/*.test.tsx",
      "scripts/**/*.test.ts",
    ],
    coverage: {
      provider: "v8",
      include: ["packages/client/src/**"],
      reporter: ["text", "json-summary"],
      thresholds: {
        lines: 100,
        statements: 100,
        branches: 100,
        functions: 100,
      },
    },
  },
});
