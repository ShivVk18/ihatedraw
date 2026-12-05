/**
 * Proves every migration that has a down.sql is reversible, on a throwaway
 * database (its name must end in _test):
 *
 *   for each migration k with down.sql:
 *     fresh schema → apply 0..k-1 → snapshot A
 *     apply k → snapshot B
 *     down k → snapshot must equal A
 *     apply k again → snapshot must equal B
 *
 * Migrations are applied as raw SQL, like `prisma migrate deploy` does.
 * Usage: pnpm --filter @sketchdoc/db db:roundtrip   (TEST_DATABASE_URL, or DATABASE_URL from the root .env.test)
 */
import { resolve } from "node:path";
import {
  REPO_ROOT,
  assertThrowawayDb,
  dropPublicSchema,
  migrationNames,
  readEnvFile,
  migrateDeploy,
  readMigration,
  schemaSnapshot,
  withClient,
} from "./lib";

async function apply(url: string, sql: string) {
  await withClient(url, (c) => c.query(sql));
}

function firstDifference(a: string, b: string): string {
  const al = a.split("\n");
  const bl = b.split("\n");
  for (let i = 0; i < Math.max(al.length, bl.length); i++) {
    if (al[i] !== bl[i]) return `line ${i + 1}:\n  expected: ${al[i] ?? "<none>"}\n  actual:   ${bl[i] ?? "<none>"}`;
  }
  return "";
}

async function main() {
  const url = assertThrowawayDb(
    process.env.TEST_DATABASE_URL ?? readEnvFile(resolve(REPO_ROOT, ".env.test")).DATABASE_URL,
    "_test",
  );
  const names = migrationNames();
  let checked = 0;
  for (let k = 0; k < names.length; k++) {
    const down = readMigration(names[k], "down.sql");
    if (!down) continue;
    await dropPublicSchema(url);
    for (let i = 0; i < k; i++) await apply(url, readMigration(names[i], "migration.sql")!);
    const before = await schemaSnapshot(url);
    await apply(url, readMigration(names[k], "migration.sql")!);
    const after = await schemaSnapshot(url);
    await apply(url, down);
    const rolledBack = await schemaSnapshot(url);
    if (rolledBack !== before) {
      throw new Error(`${names[k]}: down.sql does not restore the previous schema\n${firstDifference(before, rolledBack)}`);
    }
    await apply(url, readMigration(names[k], "migration.sql")!);
    const reapplied = await schemaSnapshot(url);
    if (reapplied !== after) {
      throw new Error(`${names[k]}: re-applying after down differs\n${firstDifference(after, reapplied)}`);
    }
    console.log(`ok  ${names[k]}  up → down → up`);
    checked++;
  }
  // Leave the database fully migrated through Prisma (with its history table) for whatever runs next.
  await dropPublicSchema(url);
  migrateDeploy(url);
  console.log(`${checked} reversible migration(s) checked`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
