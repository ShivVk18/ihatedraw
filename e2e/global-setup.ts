import { Client } from "pg";
import { rm } from "node:fs/promises";
import { E2E_DATABASE_URL, E2E_STORAGE_DIR } from "./env";

/** Starts every E2E run from an empty workspace. */
export default async function globalSetup(): Promise<void> {
  const client = new Client({ connectionString: E2E_DATABASE_URL });
  await client.connect();
  const { rows } = await client.query(`SELECT to_regclass('"Drawing"') AS t`);
  if (rows[0]?.t) {
    await client.query(`TRUNCATE "Activity", "DrawingFile", "Drawing", "Folder" RESTART IDENTITY CASCADE`);
  }
  await client.end();
  await rm(E2E_STORAGE_DIR, { recursive: true, force: true });
}
