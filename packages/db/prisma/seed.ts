/**
 * Idempotent seed (fixed ids, upserts): `pnpm --filter @sketchdoc/db db:seed`.
 * - "Demo" device user (profile: study, Biology, college, en) with 2 folders and 3 boards
 *   across fields (Krebs cycle, bakery SWOT, URL shortener) and one image.
 * - The Krebs board is SHARED (SEED.shareToken); a second "guest" device holds an EDITOR grant.
 * In dev, GET /api/dev/as-seed-user (or ?as=guest) makes a browser one of these devices.
 */
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { createBlobStoreFromEnv, storageKeys } from "@sketchdoc/storage";
import { createDb } from "../src/index";
import type { Prisma } from "../src/generated/prisma/client";
import { SEED } from "../src/testing/seed-ids";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
config({ path: resolve(repoRoot, ".env"), quiet: true });
const storageDir = process.env.STORAGE_DIR || "./storage";
process.env.STORAGE_DIR = isAbsolute(storageDir) ? storageDir : resolve(repoRoot, storageDir);

// A 1×1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

type El = { [key: string]: Prisma.InputJsonValue | null };
const box = (id: string, x: number, y: number, text: string): El[] => [
  { id, type: "rectangle", x, y, width: 180, height: 64, angle: 0, strokeColor: "#16181D", backgroundColor: "#FFFFFF",
    fillStyle: "solid", strokeWidth: 1, roughness: 0, opacity: 100, version: 1, isDeleted: false, boundElements: [{ id: `${id}_t`, type: "text" }] },
  { id: `${id}_t`, type: "text", x: x + 16, y: y + 20, width: 148, height: 24, angle: 0, text, originalText: text, fontSize: 18,
    fontFamily: 2, textAlign: "center", verticalAlign: "middle", containerId: id, strokeColor: "#16181D", version: 1, isDeleted: false },
];
const scene = (elements: El[]): Prisma.InputJsonObject => ({ elements, appState: {} });

async function main() {
  const db = createDb();
  const store = createBlobStoreFromEnv();
  try {
    for (const [id, name] of [[SEED.demoUserId, "Demo"], [SEED.guestUserId, "Guest"]] as const) {
      await db.user.upsert({ where: { id }, create: { id, name }, update: {} });
    }
    await db.user.update({
      where: { id: SEED.demoUserId },
      data: { displayName: "Demo", useCase: "study", field: "Biology", level: "college", language: "en", onboardedAt: new Date("2026-12-01T00:00:00Z") },
    });

    for (const [id, name, color, icon] of [
      [SEED.folders.biology, "Biology", "moss", "flask"],
      [SEED.folders.business, "Business ideas", "amber", "briefcase"],
    ] as const) {
      await db.folder.upsert({ where: { id }, create: { id, name, color, icon, ownerId: SEED.demoUserId }, update: {} });
    }

    const boards = [
      { id: SEED.boards.krebs, title: "Krebs cycle", folderId: SEED.folders.biology, mode: "study", field: "Biology",
        elements: [...box("k1", 0, 0, "Acetyl-CoA"), ...box("k2", 260, 0, "Citrate"), ...box("k3", 520, 0, "Isocitrate"),
          { id: "k_img", type: "image", x: 0, y: 120, width: 120, height: 120, fileId: SEED.imageFileId, status: "saved", version: 1, isDeleted: false }] },
      { id: SEED.boards.swot, title: "SWOT for a local bakery", folderId: SEED.folders.business, mode: "business", field: "Small business",
        elements: [...box("s1", 0, 0, "Strengths"), ...box("s2", 260, 0, "Weaknesses"), ...box("s3", 0, 120, "Opportunities"), ...box("s4", 260, 120, "Threats")] },
      { id: SEED.boards.urlShortener, title: "URL shortener system design", folderId: null, mode: "tech", field: "Computer science",
        elements: [...box("u1", 0, 0, "Client"), ...box("u2", 260, 0, "API service"), ...box("u3", 520, 0, "Cache"), ...box("u4", 520, 120, "Database")] },
    ];
    for (const b of boards) {
      await db.drawing.upsert({
        where: { id: b.id },
        create: { id: b.id, title: b.title, folderId: b.folderId, ownerId: SEED.demoUserId, mode: b.mode, field: b.field, sceneData: scene(b.elements) },
        update: {},
      });
    }

    // One image on the Krebs board.
    const key = storageKeys.boardFile(SEED.boards.krebs, SEED.imageFileId);
    await store.put(key, PNG, { contentType: "image/png" });
    const asset = await db.asset.upsert({
      where: { storageKey: key },
      create: { ownerId: SEED.demoUserId, drawingId: SEED.boards.krebs, kind: "BOARD_FILE", storageKey: key, mime: "image/png", bytes: PNG.byteLength, status: "READY" },
      update: { bytes: PNG.byteLength, status: "READY" },
    });
    await db.drawingFile.upsert({
      where: { drawingId_fileId: { drawingId: SEED.boards.krebs, fileId: SEED.imageFileId } },
      create: { drawingId: SEED.boards.krebs, fileId: SEED.imageFileId, assetId: asset.id },
      update: { assetId: asset.id },
    });

    // Share the Krebs board; the guest device already joined.
    await db.drawing.update({ where: { id: SEED.boards.krebs }, data: { visibility: "SHARED", shareToken: SEED.shareToken, shareRole: "EDITOR" } });
    await db.shareGrant.upsert({
      where: { drawingId_userId: { drawingId: SEED.boards.krebs, userId: SEED.guestUserId } },
      create: { drawingId: SEED.boards.krebs, userId: SEED.guestUserId, role: "EDITOR", shareToken: SEED.shareToken },
      update: { role: "EDITOR", shareToken: SEED.shareToken },
    });
    console.log(`Seeded: 2 devices, 2 folders, ${boards.length} boards, 1 image, 1 share grant (storage: ${store.driver})`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
