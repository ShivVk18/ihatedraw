import type { SceneData } from "@sketchdoc/core/contracts";
import {
  getLocalDb,
  type DocumentVisibility,
  type LocalDrawingRecord,
  type LocalSnapshotRecord,
  type PendingSyncRecord,
  type SketchAILocalDB,
} from "./db";

const MAX_SNAPSHOTS_PER_DRAWING = 20;

export async function saveLocalDrawing(
  input: Omit<LocalDrawingRecord, "updatedAt"> & { updatedAt?: string },
  db: SketchAILocalDB | null = getLocalDb(),
): Promise<void> {
  if (!db) return;
  await db.drawings.put({
    ...input,
    updatedAt: input.updatedAt ?? new Date().toISOString(),
  });
}

export async function getLocalDrawing(
  drawingId: string,
  db: SketchAILocalDB | null = getLocalDb(),
): Promise<LocalDrawingRecord | undefined> {
  if (!db) return undefined;
  return db.drawings.get(drawingId);
}

export async function markDrawingSynced(
  drawingId: string,
  version: number,
  visibility?: DocumentVisibility,
  db: SketchAILocalDB | null = getLocalDb(),
): Promise<void> {
  if (!db) return;
  await db.transaction("rw", db.drawings, db.pendingSync, async () => {
    const existing = await db.drawings.get(drawingId);
    if (existing) {
      await db.drawings.update(drawingId, {
        version,
        dirty: false,
        ...(visibility ? { visibility } : {}),
        updatedAt: new Date().toISOString(),
      });
    }
    await db.pendingSync.delete(drawingId);
  });
}

export async function queueOfflineSync(
  drawingId: string,
  baseVersion: number,
  sceneData: SceneData,
  db: SketchAILocalDB | null = getLocalDb(),
): Promise<void> {
  if (!db) return;
  await db.pendingSync.put({
    drawingId,
    baseVersion,
    sceneData,
    queuedAt: new Date().toISOString(),
  });
}

export async function getPendingSyncs(
  db: SketchAILocalDB | null = getLocalDb(),
): Promise<PendingSyncRecord[]> {
  if (!db) return [];
  return db.pendingSync.orderBy("queuedAt").toArray();
}

export async function createLocalSnapshot(
  drawingId: string,
  sceneData: SceneData,
  label = "Auto snapshot",
  db: SketchAILocalDB | null = getLocalDb(),
): Promise<number | undefined> {
  if (!db) return undefined;
  const id = await db.snapshots.add({
    drawingId,
    label,
    sceneData,
    createdAt: new Date().toISOString(),
  });

  // Prune older snapshots beyond MAX_SNAPSHOTS_PER_DRAWING.
  const all = await db.snapshots.where("drawingId").equals(drawingId).sortBy("createdAt");
  if (all.length > MAX_SNAPSHOTS_PER_DRAWING) {
    const toDelete = all
      .slice(0, all.length - MAX_SNAPSHOTS_PER_DRAWING)
      .map((s) => s.id)
      .filter((sid): sid is number => sid !== undefined);
    if (toDelete.length > 0) await db.snapshots.bulkDelete(toDelete);
  }
  return id;
}

export async function listLocalSnapshots(
  drawingId: string,
  db: SketchAILocalDB | null = getLocalDb(),
): Promise<LocalSnapshotRecord[]> {
  if (!db) return [];
  const list = await db.snapshots.where("drawingId").equals(drawingId).sortBy("createdAt");
  return list.reverse();
}

export async function getPreference<T>(
  key: string,
  fallback: T,
  db: SketchAILocalDB | null = getLocalDb(),
): Promise<T> {
  if (!db) return fallback;
  const row = await db.preferences.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setPreference<T>(
  key: string,
  value: T,
  db: SketchAILocalDB | null = getLocalDb(),
): Promise<void> {
  if (!db) return;
  await db.preferences.put({ key, value });
}
