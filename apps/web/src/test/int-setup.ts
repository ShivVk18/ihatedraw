/**
 * Runs before every integration test file, before it imports app code: points
 * Prisma at the test database and storage at a temp dir, then empties the tables.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll } from "vitest";
import { testDatabaseUrl, truncateAll } from "@sketchdoc/db/testing";

process.env.DATABASE_URL = testDatabaseUrl();
process.env.STORAGE_DRIVER = "fs";
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), "sketchdoc-int-"));
process.env.STORAGE_SIGNING_SECRET = "int-test-storage-secret";
process.env.COOKIE_SECRET = "int-test-cookie-secret";
process.env.REALTIME_JWT_SECRET = "int-test-realtime-secret";
process.env.NEXT_PUBLIC_COLLAB_WS_URL = "ws://localhost:1240";

beforeAll(async () => {
  const { db } = await import("@sketchdoc/db");
  await truncateAll(db);
});
