import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * E2E smoke tests (Agent B, ADR-015/016). They run against `next start` on
 * port 3500 with the `*_e2e` database only, never the dev database.
 * Build first with `NEXT_PUBLIC_E2E=1 NEXT_PUBLIC_COLLAB_WS_URL=ws://localhost:1240 pnpm --filter @sketchdoc/web build`,
 * then `pnpm --filter @sketchdoc/web test:e2e`. Realtime runs on 1240 (C's test port).
 */
const repoRoot = resolve(__dirname, "../..");

function readEnvFile(file: string): Record<string, string> {
  const path = resolve(repoRoot, file);
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/.exec(line);
    if (m) out[m[1]!] = m[2]!;
  }
  return out;
}

const e2eUrl = process.env.E2E_DATABASE_URL ?? readEnvFile(".env.e2e").E2E_DATABASE_URL ?? "";
const dbName = e2eUrl.split("?")[0]?.split("/").pop() ?? "";
const dbOk = e2eUrl !== "" && dbName.endsWith("_e2e");
if (!dbOk) process.env.E2E_SKIP_REASON = "E2E_DATABASE_URL is missing or does not name a *_e2e database";
process.env.E2E_DATABASE_URL = e2eUrl;

const port = Number(process.env.E2E_PORT ?? 3500);
const REALTIME_SECRET = "sketchdoc-e2e-realtime-secret";
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./e2e",
  testIgnore: ["platform/**"],
  outputDir: "./e2e/.results",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  use: { baseURL, trace: "retain-on-failure" },
  grepInvert: process.env.E2E_SCREENS ? undefined : /@screens/,
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    {
      name: "mobile",
      use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    },
  ],
  // Web (next start, built with NEXT_PUBLIC_COLLAB_WS_URL=ws://localhost:1240) and realtime on 1240.
  webServer: dbOk
    ? [
        {
          command: `pnpm exec next start -p ${port}`,
          url: baseURL,
          reuseExistingServer: false,
          timeout: 60_000,
          env: {
            DATABASE_URL: e2eUrl,
            STORAGE_DRIVER: "fs",
            STORAGE_DIR: resolve(repoRoot, ".storage-e2e"),
            NODE_ENV: "production",
            SKETCHDOC_ALLOW_DEV_SECRETS: "1",
            REALTIME_JWT_SECRET: REALTIME_SECRET,
          },
        },
        {
          command: "pnpm --filter @sketchdoc/realtime start",
          cwd: repoRoot,
          port: 1240,
          reuseExistingServer: false,
          timeout: 60_000,
          env: { DATABASE_URL: e2eUrl, COLLAB_PORT: "1240", REALTIME_JWT_SECRET: REALTIME_SECRET, REALTIME_ALLOWED_ORIGINS: "" },
        },
      ]
    : undefined,
});
