/**
 * Data, not just schema, survives the asset migrations in both directions.
 * Runs on ihatedraw_test (raw SQL, like `prisma migrate deploy`), then leaves it fully migrated.
 */
import { afterAll, describe, expect, it } from "vitest";
import { dropPublicSchema, migrateDeploy, migrationNames, readMigration, withClient } from "../../scripts/lib";
import { testDatabaseUrl } from "../testing";

const url = testDatabaseUrl();
const run = (sql: string) => withClient(url, (c) => c.query(sql));
const rows = async (sql: string) => withClient(url, async (c) => (await c.query(sql)).rows);

afterAll(async () => {
  await dropPublicSchema(url);
  migrateDeploy(url);
});

describe("asset migrations keep data", () => {
  it("backfills assets from legacy keys, and down.sql restores the keys", async () => {
    const names = migrationNames();
    const assets = names.findIndex((n) => n.endsWith("_assets"));
    await dropPublicSchema(url);
    for (const n of names.slice(0, assets)) await run(readMigration(n, "migration.sql")!);

    await run(`
      INSERT INTO "User" (id, name) VALUES ('u_owner_000000000001', 'Me');
      INSERT INTO "Folder" (id, name, "ownerId", "updatedAt", "coverKey") VALUES ('f1', 'Bio', 'u_owner_000000000001', now(), 'folders/f1/cover-a.jpg');
      INSERT INTO "Drawing" (id, title, "ownerId", "sceneData", "updatedAt", "thumbnailKey")
        VALUES ('d1', 'Krebs', 'u_owner_000000000001', '{"elements":[],"appState":{}}', now(), 'drawings/d1/thumb-a.png');
      INSERT INTO "DrawingFile" ("drawingId", "fileId", "mimeType", size, "storageKey") VALUES ('d1', 'img', 'image/webp', 1234, 'drawings/d1/files/img');
    `);

    await run(readMigration(names[assets], "migration.sql")!);
    await run(readMigration(names[assets + 1], "migration.sql")!);
    expect(await rows(`SELECT kind, "storageKey", mime, bytes, status FROM "Asset" ORDER BY kind`)).toEqual([
      { kind: "BOARD_FILE", storageKey: "drawings/d1/files/img", mime: "image/webp", bytes: 1234, status: "READY" },
      { kind: "THUMBNAIL", storageKey: "drawings/d1/thumb-a.png", mime: "image/png", bytes: 0, status: "READY" },
      { kind: "COVER", storageKey: "folders/f1/cover-a.jpg", mime: "image/jpeg", bytes: 0, status: "READY" },
    ]);

    await run(readMigration(names[assets + 1], "down.sql")!);
    expect(await rows(`SELECT "mimeType", size, "storageKey" FROM "DrawingFile"`)).toEqual([
      { mimeType: "image/webp", size: 1234, storageKey: "drawings/d1/files/img" },
    ]);
    expect(await rows(`SELECT "thumbnailKey" FROM "Drawing"`)).toEqual([{ thumbnailKey: "drawings/d1/thumb-a.png" }]);
    expect(await rows(`SELECT "coverKey" FROM "Folder"`)).toEqual([{ coverKey: "folders/f1/cover-a.jpg" }]);

    await run(readMigration(names[assets], "down.sql")!);
    expect(await rows(`SELECT count(*)::int AS n FROM "DrawingFile"`)).toEqual([{ n: 1 }]);
  });

  it("maps COMMENTER members back to VIEWER when share_grants is rolled back", async () => {
    const names = migrationNames();
    const grants = names.findIndex((n) => n.endsWith("_share_grants"));
    await dropPublicSchema(url);
    for (const n of names.slice(0, grants + 1)) await run(readMigration(n, "migration.sql")!);
    await run(`
      INSERT INTO "User" (id, name) VALUES ('u_owner_000000000001', 'Me');
      INSERT INTO "Drawing" (id, title, "ownerId", "sceneData", "updatedAt") VALUES ('d1', 'K', 'u_owner_000000000001', '{}', now());
      INSERT INTO "DrawingMember" (id, "drawingId", email, role) VALUES ('m1', 'd1', 'a@b.c', 'COMMENTER');
    `);
    await run(readMigration(names[grants], "down.sql")!);
    expect(await rows(`SELECT role FROM "DrawingMember"`)).toEqual([{ role: "VIEWER" }]);
  });
});
