import Dexie, { type Table } from "dexie";
import type { SceneData } from "@sketchdoc/core/contracts";

export type DocumentVisibility = "PRIVATE" | "SHARED";

export interface LocalDrawingRecord {
  id: string;
  title: string;
  folderId: string | null;
  visibility: DocumentVisibility;
  sceneData: SceneData;
  version: number;
  dirty: boolean;
  updatedAt: string;
}

export interface LocalSnapshotRecord {
  id?: number;
  drawingId: string;
  label: string;
  sceneData: SceneData;
  createdAt: string;
}

export interface PendingSyncRecord {
  drawingId: string;
  baseVersion: number;
  sceneData: SceneData;
  queuedAt: string;
}

export interface LocalPreferenceRecord {
  key: string;
  value: unknown;
}

export class SketchDocLocalDB extends Dexie {
  drawings!: Table<LocalDrawingRecord, string>;
  snapshots!: Table<LocalSnapshotRecord, number>;
  pendingSync!: Table<PendingSyncRecord, string>;
  preferences!: Table<LocalPreferenceRecord, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      drawings: "id, folderId, visibility, dirty, updatedAt",
      snapshots: "++id, drawingId, createdAt",
      pendingSync: "drawingId, queuedAt",
      preferences: "key",
    });
  }
}

/** @deprecated alias kept for existing imports. */
export type SketchAILocalDB = SketchDocLocalDB;

/**
 * Local cache per device user (ADR-017): `outpost_local_<userId>`. The user id
 * comes from GET /api/me; it is cached so the first reads of a session use
 * the right store before /api/me answers.
 */
const LEGACY_DB = "sketchai_local";
const USER_KEY = "outpost:local-user";
const dbName = (userId: string | null) => `outpost_local_${userId ?? "device"}`;

let dbInstance: SketchDocLocalDB | null = null;

function cachedUserId(): string | null {
  try {
    return window.localStorage.getItem(USER_KEY);
  } catch {
    return null;
  }
}

export function getLocalDb(): SketchDocLocalDB | null {
  if (typeof indexedDB === "undefined") return null;
  dbInstance ??= new SketchDocLocalDB(dbName(cachedUserId()));
  return dbInstance;
}

/** Copies every table of `sourceName` into `target`, then deletes the source database. */
async function moveInto(target: SketchDocLocalDB, sourceName: string): Promise<void> {
  if (!(await Dexie.exists(sourceName))) return;
  const source = new SketchDocLocalDB(sourceName);
  try {
    await source.open();
    for (const table of ["drawings", "snapshots", "pendingSync", "preferences"] as const) {
      const rows = await source.table(table).toArray();
      if (table === "snapshots") {
        for (const row of rows) delete (row as { id?: number }).id;
        if (rows.length) await target.table(table).bulkAdd(rows);
      } else if (rows.length) {
        // Rows already in the target are newer and win.
        const keyPath = source.table(table).schema.primKey.keyPath as string;
        const existing = new Set(await target.table(table).toCollection().primaryKeys());
        await target.table(table).bulkPut(rows.filter((r) => !existing.has((r as Record<string, string>)[keyPath]!)));
      }
    }
  } finally {
    source.close();
  }
  await Dexie.delete(sourceName);
}

/** Call once the device user id is known: switches to that user's store and migrates old ones. */
export async function setLocalDbUser(userId: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  try {
    window.localStorage.setItem(USER_KEY, userId);
  } catch {
    /* private mode */
  }
  const name = dbName(userId);
  const previous = dbInstance;
  let current = previous;
  if (!current || current.name !== name) {
    previous?.close();
    current = new SketchDocLocalDB(name);
    dbInstance = current;
    if (previous) await moveInto(current, previous.name).catch(() => undefined);
    await moveInto(current, dbName(null)).catch(() => undefined);
  }
  await moveInto(current, LEGACY_DB).catch(() => undefined);
}
