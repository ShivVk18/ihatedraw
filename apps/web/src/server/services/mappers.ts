import type { Activity, Drawing, Folder } from "@outpost/db/client";
import {
  FOLDER_COLORS,
  FOLDER_ICONS,
  type FolderColor,
  type FolderIcon,
  sceneDataSchema,
  EMPTY_SCENE,
  type ActivityDTO,
  type DrawingDTO,
  type DrawingMetaDTO,
  type FolderDTO,
  type SceneData,
} from "@outpost/core/contracts";

const versionOf = (key: string) => encodeURIComponent(key.split("/").pop() ?? "");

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
    coverUrl: f.coverKey ? `/api/folders/${f.id}/cover?v=${versionOf(f.coverKey)}` : null,
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  };
}

type DrawingMetaRow = Omit<Drawing, "sceneData" | "shareToken">;

export function toDrawingMetaDTO(d: DrawingMetaRow): DrawingMetaDTO {
  return {
    id: d.id,
    title: d.title,
    folderId: d.folderId,
    version: d.version,
    isFavorite: d.isFavorite,
    visibility: d.visibility,
    thumbnailUrl: d.thumbnailKey
      ? `/api/drawings/${d.id}/thumbnail?v=${versionOf(d.thumbnailKey)}`
      : null,
    lastOpenedAt: d.lastOpenedAt?.toISOString() ?? null,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

export function parseStoredScene(value: unknown): SceneData {
  const parsed = sceneDataSchema.safeParse(value);
  return parsed.success ? parsed.data : EMPTY_SCENE;
}

export function toDrawingDTO(d: Drawing, fileIds: string[]): Omit<DrawingDTO, "inTrash"> {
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
  thumbnailKey: true,
  isFavorite: true,
  visibility: true,
  lastOpenedAt: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;
