import type { Activity, Drawing, Folder } from "@sketchdoc/db/client";
import {
  FOLDER_COLORS,
  FOLDER_ICONS,
  type FolderColor,
  type FolderIcon,
  sceneDataSchema,
  EMPTY_SCENE,
  type ActivityDTO,
  type DrawingDTO,
  type FolderDTO,
  type SceneData,
} from "@sketchdoc/core/contracts";

import type { BoardMetaDTO, BoardMode, Language } from "@/server/contracts-local";
import { BOARD_MODES, LANGUAGES } from "@/server/contracts-local";

export function toFolderDTO(f: Folder): FolderDTO {
  return {
    id: f.id,
    name: f.name,
    parentId: f.parentId,
    description: f.description,
    // Unknown keys (e.g. from an older client) fall back to the defaults.
    color: (FOLDER_COLORS as readonly string[]).includes(f.color) ? (f.color as FolderColor) : "stone",
    icon: (FOLDER_ICONS as readonly string[]).includes(f.icon) ? (f.icon as FolderIcon) : "folder",
    isPinned: f.isPinned,
    coverUrl: f.coverAssetId ? `/api/folders/${f.id}/cover?v=${encodeURIComponent(f.coverAssetId)}` : null,
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  };
}

type DrawingMetaRow = Pick<
  Drawing,
  | "id"
  | "title"
  | "folderId"
  | "version"
  | "isFavorite"
  | "visibility"
  | "thumbnailAssetId"
  | "mode"
  | "field"
  | "language"
  | "lastOpenedAt"
  | "createdAt"
  | "updatedAt"
>;

// Stored as text (ADR-013 values); anything unknown falls back to the defaults.
const toMode = (v: string): BoardMode => ((BOARD_MODES as readonly string[]).includes(v) ? (v as BoardMode) : "personal");
const toLanguage = (v: string): Language => ((LANGUAGES as readonly string[]).includes(v) ? (v as Language) : "en");

export function toDrawingMetaDTO(d: DrawingMetaRow): BoardMetaDTO {
  return {
    id: d.id,
    title: d.title,
    folderId: d.folderId,
    version: d.version,
    isFavorite: d.isFavorite,
    visibility: d.visibility,
    thumbnailUrl: d.thumbnailAssetId
      ? `/api/drawings/${d.id}/thumbnail?v=${encodeURIComponent(d.thumbnailAssetId)}`
      : null,
    mode: toMode(d.mode),
    field: d.field,
    language: toLanguage(d.language),
    lastOpenedAt: d.lastOpenedAt?.toISOString() ?? null,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

export function parseStoredScene(value: unknown): SceneData {
  const parsed = sceneDataSchema.safeParse(value);
  return parsed.success ? parsed.data : EMPTY_SCENE;
}

export function toDrawingDTO(d: Drawing, fileIds: string[]): Omit<DrawingDTO, "inTrash"> & BoardMetaDTO {
  return { ...toDrawingMetaDTO(d), sceneData: parseStoredScene(d.sceneData), fileIds };
}

export function toActivityDTO(a: Activity): ActivityDTO {
  return {
    id: a.id,
    type: a.type,
    targetId: a.targetId,
    targetName: a.targetName,
    createdAt: a.createdAt.toISOString(),
  };
}

/** Prisma `select` for drawing metadata (everything except the heavy scene JSON). */
export const drawingMetaSelect = {
  id: true,
  title: true,
  folderId: true,
  ownerId: true,
  version: true,
  thumbnailAssetId: true,
  mode: true,
  field: true,
  language: true,
  isFavorite: true,
  visibility: true,
  lastOpenedAt: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;
