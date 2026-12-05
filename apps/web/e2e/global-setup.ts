import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

/**
 * Resets and seeds the *_e2e database with C's script (it refuses any other
 * database). If the database is unreachable, specs skip.
 */
export default function globalSetup() {
  if (process.env.E2E_SKIP_REASON) return;
  try {
    execFileSync("pnpm", ["--filter", "@sketchdoc/db", "db:e2e:reset"], {
      cwd: resolve(__dirname, "../../.."),
      env: process.env,
      stdio: "pipe",
    });
  } catch (err) {
    process.env.E2E_SKIP_REASON = `e2e database unavailable: ${(err as Error).message.split("\n")[0]}`;
  }
}
