/**
 * Helpers for scripts that reset, migrate and inspect throwaway databases
 * (ihatedraw_test, ihatedraw_e2e). They never run against the dev database:
 * every entry point checks the database name first.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import pg from "pg";

export const DB_PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const REPO_ROOT = resolve(DB_PACKAGE_DIR, "../..");
export const MIGRATIONS_DIR = resolve(DB_PACKAGE_DIR, "prisma/migrations");

/** Reads KEY=value pairs from a dotenv file without touching process.env. */
export function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    out[m[1]] = m[2].replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
  }
  return out;
}

export function databaseName(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
}

/** Throws unless the URL's database name ends with `suffix` (e.g. "_test", "_e2e"). */
export function assertThrowawayDb(url: string | undefined, suffix: "_test" | "_e2e"): string {
  if (!url) throw new Error(`No database URL given (expected a database whose name ends in ${suffix})`);
  const name = databaseName(url);
  if (!name.endsWith(suffix)) {
    throw new Error(`Refusing to touch database "${name}": its name must end in "${suffix}"`);
  }
  return url;
}

export async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Drops every object in the public schema. */
export async function dropPublicSchema(url: string): Promise<void> {
  await withClient(url, async (c) => {
    await c.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
  });
}

/** Env for a child Prisma CLI process pinned to `url` (the root .env is never read for the URL). */
export function prismaEnv(url: string): NodeJS.ProcessEnv {
  return { ...process.env, DATABASE_URL: url, DIRECT_DATABASE_URL: url, PRISMA_HIDE_UPDATE_MESSAGE: "1" };
}

export function prisma(args: string[], url: string): string {
  return execFileSync("pnpm", ["exec", "prisma", ...args], {
    cwd: DB_PACKAGE_DIR,
    env: prismaEnv(url),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function migrateDeploy(url: string): void {
  prisma(["migrate", "deploy"], url);
}

/**
 * A stable, text snapshot of the public schema: tables, columns, constraints,
 * indexes, enums and views. Used to prove that a down-migration restores the
 * schema exactly. Independent of pg_dump versions. `_prisma_migrations` is skipped.
 */
export async function schemaSnapshot(url: string): Promise<string> {
  return withClient(url, async (c) => {
    const parts: string[] = [];
    const q = async (title: string, sql: string) => {
      const { rows } = await c.query(sql);
      parts.push(`## ${title}`, ...rows.map((r) => Object.values(r).join(" | ")));
    };
    await q(
      "columns",
      `SELECT table_name, column_name, data_type, udt_name, is_nullable, coalesce(column_default, '')
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'
        ORDER BY table_name, column_name`,
    );
    await q(
      "constraints",
      `SELECT rel.relname, con.conname, pg_get_constraintdef(con.oid)
         FROM pg_constraint con JOIN pg_class rel ON rel.oid = con.conrelid
         JOIN pg_namespace n ON n.oid = rel.relnamespace
        WHERE n.nspname = 'public' AND rel.relname <> '_prisma_migrations'
        ORDER BY rel.relname, con.conname`,
    );
    await q(
      "indexes",
      `SELECT tablename, indexname, indexdef FROM pg_indexes
        WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
        ORDER BY tablename, indexname`,
    );
    await q(
      "enums",
      `SELECT t.typname, string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder)
         FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
         JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' GROUP BY t.typname ORDER BY t.typname`,
    );
    await q(
      "views",
      `SELECT table_name, view_definition FROM information_schema.views
        WHERE table_schema = 'public' ORDER BY table_name`,
    );
    return parts.join("\n");
  });
}

/** Migration folder names in order. */
export function migrationNames(): string[] {
  return execFileSync("ls", [MIGRATIONS_DIR], { encoding: "utf8" })
    .split("\n")
    .filter((n) => /^\d{14}_/.test(n))
    .sort();
}

export function readMigration(name: string, file: "migration.sql" | "down.sql"): string | null {
  const path = resolve(MIGRATIONS_DIR, name, file);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}
