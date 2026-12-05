/**
 * Test helpers for integration tests against the throwaway `ihatedraw_test`
 * database. Never import from app code.
 */
import { resolve } from "node:path";
import type { PrismaClient } from "../generated/prisma/client";
import { REPO_ROOT, assertThrowawayDb, dropPublicSchema, migrateDeploy, readEnvFile } from "../../scripts/lib";

export { assertThrowawayDb, readEnvFile } from "../../scripts/lib";

/** TEST_DATABASE_URL, or DATABASE_URL from the root .env.test. Must end in _test. */
export function testDatabaseUrl(): string {
  return assertThrowawayDb(
    process.env.TEST_DATABASE_URL ?? readEnvFile(resolve(REPO_ROOT, ".env.test")).DATABASE_URL,
    "_test",
  );
}

/** Drops the schema and applies every migration. */
export async function resetTestDatabase(url = testDatabaseUrl()): Promise<void> {
  assertThrowawayDb(url, "_test");
  await dropPublicSchema(url);
  migrateDeploy(url);
}

/** Empties every table except the migration history. */
export async function truncateAll(db: PrismaClient): Promise<void> {
  const url = process.env.DATABASE_URL;
  assertThrowawayDb(url, "_test");
  const rows = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (rows.length === 0) return;
  await db.$executeRawUnsafe(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
}
