import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const resolve = {
  alias: {
    "@": path.resolve(__dirname, "./src"),
    "server-only": path.resolve(__dirname, "./src/tests/__mocks__/server-only.ts"),
  },
};

export default defineConfig({
  plugins: [react()],
  resolve,
  test: {
    globals: true,
    passWithNoTests: true,
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      exclude: ["node_modules/", ".next/", "src/tests/", "*.config.*"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          setupFiles: ["./src/tests/setup.ts"],
          include: ["src/**/*.test.{ts,tsx}"],
          exclude: ["src/tests/integration/**", "node_modules", ".next"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          environment: "node",
          include: ["src/tests/integration/**/*.test.ts"],
          testTimeout: 60_000,
          hookTimeout: 60_000,
          fileParallelism: false,
        },
      },
    ],
  },
});
