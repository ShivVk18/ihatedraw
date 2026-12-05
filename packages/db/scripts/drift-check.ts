/**
 * Fails if prisma/schema.prisma and the migrations disagree: applies every
 * migration to the throwaway test database, then diffs it against the schema.
 * Usage: pnpm --filter @sketchdoc/db db:drift   (TEST_DATABASE_URL, or the root .env.test)
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { DB_PACKAGE_DIR, REPO_ROOT, assertThrowawayDb, dropPublicSchema, migrateDeploy, prismaEnv, readEnvFile } from "./lib";

async function main() {
  const url = assertThrowawayDb(
    process.env.TEST_DATABASE_URL ?? readEnvFile(resolve(REPO_ROOT, ".env.test")).DATABASE_URL,
    "_test",
  );
  await dropPublicSchema(url);
  migrateDeploy(url);
  try {
    execFileSync(
      "pnpm",
      ["exec", "prisma", "migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"],
      { cwd: DB_PACKAGE_DIR, env: prismaEnv(url), stdio: "inherit" },
    );
  } catch {
    console.error("Drift: schema.prisma does not match the migrations (diff above)");
    process.exit(1);
  }
  console.log("No drift between migrations and schema.prisma");
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
