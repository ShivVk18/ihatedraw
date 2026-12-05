import { defineConfig } from "vitest/config";

/** Runs the scripts in this folder (not part of `pnpm test`). */
export default defineConfig({
  test: { environment: "node", include: ["scripts/**/*.run.ts"], testTimeout: 120_000 },
});
