import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

/**
 * Applies migrations to the *_e2e database (until C's `db:e2e:reset` lands).
 * Refuses any other database. If the database is unreachable, specs skip.
 */
export default function globalSetup() {
  const url = process.env.E2E_DATABASE_URL ?? "";
  if (process.env.E2E_SKIP_REASON) return;
  if (!/_e2e(\?|$)/.test(url)) {
    process.env.E2E_SKIP_REASON = "refusing a non-*_e2e database";
    return;
  }
  try {
    execFileSync("pnpm", ["--filter", "@outpost/db", "exec", "prisma", "migrate", "deploy"], {
      cwd: resolve(__dirname, "../../.."),
      env: { ...process.env, DATABASE_URL: url },
      stdio: "pipe",
    });
  } catch (err) {
    process.env.E2E_SKIP_REASON = `e2e database unavailable: ${(err as Error).message.split("\n")[0]}`;
  }
}
