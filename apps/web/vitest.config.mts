import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = fileURLToPath(new URL("./src", import.meta.url));
const emptyModule = fileURLToPath(new URL("./src/test/empty-module.ts", import.meta.url));

/**
 * Two projects:
 *   unit — pure tests (`*.test.ts`), part of `pnpm test`.
 *   int  — Postgres-backed tests (`*.int.test.ts`) against ihatedraw_test (root .env.test,
 *          or TEST_DATABASE_URL), run by `pnpm test:int`. Files run one at a time.
 */
export default defineConfig({
  resolve: { alias: { "@": src, "server-only": emptyModule } },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: ["src/**/*.test.ts"],
          exclude: ["src/**/*.int.test.ts", "**/node_modules/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "int",
          environment: "node",
          include: ["src/**/*.int.test.ts"],
          globalSetup: ["./src/test/int-global-setup.ts"],
          setupFiles: ["./src/test/int-setup.ts"],
          fileParallelism: false,
          testTimeout: 20000,
          hookTimeout: 60000,
        },
      },
    ],
  },
});
