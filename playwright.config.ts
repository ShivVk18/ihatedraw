import { defineConfig, devices } from "@playwright/test";
import { E2E_DATABASE_URL, E2E_STORAGE_DIR } from "./e2e/env";

const PORT = 3200;
// Isolated database + blob dir so E2E runs never touch development data.
const E2E_ENV = {
  DATABASE_URL: E2E_DATABASE_URL,
  STORAGE_DIR: E2E_STORAGE_DIR,
};

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    viewport: { width: 1400, height: 900 },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1400, height: 900 } } }],
  webServer: {
    command: `npx prisma migrate deploy && npx next build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/workspace`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: E2E_ENV,
  },
});
