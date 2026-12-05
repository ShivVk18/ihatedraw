/**
 * Resets the E2E database (ADR-016): drops the schema, applies every migration
 * and runs the seed. Refuses any database whose name does not end in _e2e.
 * The URL comes from E2E_DATABASE_URL (env, or the root .env.e2e).
 *
 *   pnpm --filter @sketchdoc/db db:e2e:reset
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { DB_PACKAGE_DIR, REPO_ROOT, assertThrowawayDb, dropPublicSchema, migrateDeploy, prismaEnv, readEnvFile } from "./lib";

async function main() {
  const url = assertThrowawayDb(
    process.env.E2E_DATABASE_URL ?? readEnvFile(resolve(REPO_ROOT, ".env.e2e")).E2E_DATABASE_URL,
    "_e2e",
  );
  await dropPublicSchema(url);
  migrateDeploy(url);
  execFileSync("pnpm", ["exec", "tsx", "prisma/seed.ts"], { cwd: DB_PACKAGE_DIR, env: prismaEnv(url), stdio: "inherit" });
  console.log("E2E database reset and seeded");
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
