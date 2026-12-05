import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

/** Fresh, seeded ihatedraw_e2e before the run. The reset script refuses other databases. */
export default function globalSetup(): void {
  const repoRoot = resolve(__dirname, "../../../..");
  execFileSync("pnpm", ["--filter", "@sketchdoc/db", "db:e2e:reset"], {
    cwd: repoRoot,
    stdio: "inherit",
    env: { ...process.env, STORAGE_DIR: resolve(repoRoot, ".storage-e2e") },
  });
}
