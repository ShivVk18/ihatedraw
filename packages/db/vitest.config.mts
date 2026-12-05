import { defineConfig } from "vitest/config";

/** Postgres-backed tests only (`*.int.test.ts`, ihatedraw_test); run by `pnpm test:int`. */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.int.test.ts"],
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});
