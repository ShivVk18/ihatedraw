import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";

/**
 * Agent C's platform e2e (ADR-015/016): web on :3600 against ihatedraw_e2e.
 *   pnpm --filter @sketchdoc/web test:e2e:platform
 * globalSetup resets and seeds the e2e database (pnpm --filter @sketchdoc/db db:e2e:reset).
 */
const repoRoot = resolve(__dirname, "../../../..");
const storageDir = resolve(repoRoot, ".storage-e2e");
const PORT = 3600;
// E2E_DATABASE_URL: env (CI) or the root .env.e2e (local). The reset script checks the _e2e suffix.
loadDotenv({ path: resolve(repoRoot, ".env.e2e"), quiet: true });
if (!process.env.E2E_DATABASE_URL?.match(/_e2e(\?|$)/)) throw new Error("E2E_DATABASE_URL must point at a database ending in _e2e");

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  globalSetup: "./global-setup.ts",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm exec next dev -p ${PORT}`,
    cwd: resolve(repoRoot, "apps/web"),
    url: `http://localhost:${PORT}/api/me`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
      STORAGE_DRIVER: "fs",
      STORAGE_DIR: storageDir,
      NEXT_PUBLIC_COLLAB_WS_URL: "ws://localhost:1240",
    },
  },
});
