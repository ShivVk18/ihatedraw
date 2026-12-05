/**
 * Rolls back one migration: runs its hand-written down.sql in one transaction
 * and removes its row from _prisma_migrations, so `migrate deploy` can apply
 * it again. Only the most recently applied migration may be rolled back.
 *
 *   pnpm --filter @sketchdoc/db db:down <migration_name>            # uses DATABASE_URL
 *   pnpm --filter @sketchdoc/db db:down <migration_name> --yes      # required for non-throwaway DBs
 */
import { config } from "dotenv";
import { resolve } from "node:path";
import { REPO_ROOT, databaseName, readMigration, withClient } from "./lib";

config({ path: resolve(REPO_ROOT, ".env"), quiet: true });

async function main() {
  const [name, ...flags] = process.argv.slice(2);
  if (!name) throw new Error("Usage: db:down <migration_name> [--yes]");
  const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const dbName = databaseName(url);
  const throwaway = /_(test|e2e)$/.test(dbName);
  if (!throwaway && !flags.includes("--yes")) {
    throw new Error(`"${dbName}" is not a throwaway database. Re-run with --yes to roll back "${name}" on it.`);
  }
  const down = readMigration(name, "down.sql");
  if (!down) throw new Error(`No down.sql for migration "${name}"`);

  await withClient(url, async (c) => {
    const { rows } = await c.query<{ migration_name: string }>(
      `SELECT migration_name FROM "_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
        ORDER BY finished_at DESC, migration_name DESC LIMIT 1`,
    );
    if (rows[0]?.migration_name !== name) {
      throw new Error(`"${name}" is not the latest applied migration (latest: ${rows[0]?.migration_name ?? "none"})`);
    }
    await c.query("BEGIN");
    try {
      await c.query(down);
      await c.query(`DELETE FROM "_prisma_migrations" WHERE migration_name = $1`, [name]);
      await c.query("COMMIT");
    } catch (err) {
      await c.query("ROLLBACK");
      throw err;
    }
  });
  console.log(`Rolled back ${name} on ${dbName}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
