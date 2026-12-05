import Dexie, { type Table } from "dexie";
import type { SceneData } from "@outpost/core/contracts";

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

export class SketchAILocalDB extends Dexie {
  drawings!: Table<LocalDrawingRecord, string>;
  snapshots!: Table<LocalSnapshotRecord, number>;
  pendingSync!: Table<PendingSyncRecord, string>;
  preferences!: Table<LocalPreferenceRecord, string>;

  constructor(name = "sketchai_local") {
    super(name);
    this.version(1).stores({
      drawings: "id, folderId, visibility, dirty, updatedAt",
      snapshots: "++id, drawingId, createdAt",
      pendingSync: "drawingId, queuedAt",
      preferences: "key",
    });
  }
}

let dbInstance: SketchAILocalDB | null = null;

export function getLocalDb(): SketchAILocalDB | null {
  if (typeof indexedDB === "undefined") return null;
  dbInstance ??= new SketchAILocalDB();
  return dbInstance;
}
