/**
 * Typed browser client for the REST API. All network access from the UI goes
 * through here so error handling is uniform.
 */
import type {
  ActivityDTO,
  ApiErrorBody,
  ApiErrorCode,
  DrawingDTO,
  DrawingMetaDTO,
  FolderDTO,
  FolderColor,
  FolderDeleteResultDTO,
  FolderIcon,
  RestoreResultDTO,
  SaveSceneResultDTO,
  SceneData,
  SettingsDTO,
  TrashDTO,
  WorkspaceSnapshotDTO,
} from "@outpost/core/contracts";
import { signedUpload, signedUploadsEnabled } from "./platform/uploads";

/** TODO(agent/infra merge): `BoardRole` from @outpost/core. */
export type BoardRole = "OWNER" | "EDITOR" | "COMMENTER" | "VIEWER";

export type FolderPatch = {
  name?: string;
  parentId?: string | null;
  description?: string;
  color?: FolderColor;
  icon?: FolderIcon;
  isPinned?: boolean;
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: {
        ...(init.body && typeof init.body === "string" ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError(0, "INTERNAL", "Network error — check your connection");
  }
  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (body as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? "INTERNAL", err?.message ?? `Request failed (${res.status})`, err?.details);
  }
  return body as T;
}

const jsonBody = (data: unknown) => JSON.stringify(data);

export const api = {
  workspace: () => request<WorkspaceSnapshotDTO>("/api/workspace", { cache: "no-store" }),
  activity: (limit = 30) => request<ActivityDTO[]>(`/api/activity?limit=${limit}`, { cache: "no-store" }),

  updateSettings: (input: SettingsDTO) =>
    request<SettingsDTO>("/api/settings", { method: "PATCH", body: jsonBody(input) }),

  createFolder: (input: { name: string; parentId: string | null; color?: FolderColor; icon?: FolderIcon; description?: string }) =>
    request<FolderDTO>("/api/folders", { method: "POST", body: jsonBody(input) }),
  updateFolder: (id: string, input: FolderPatch) =>
    request<FolderDTO>(`/api/folders/${id}`, { method: "PATCH", body: jsonBody(input) }),
  deleteFolder: (id: string, recursive: boolean) =>
    request<FolderDeleteResultDTO>(`/api/folders/${id}?recursive=${recursive}`, { method: "DELETE" }),
  trashFolder: (id: string) => request<FolderDeleteResultDTO>(`/api/folders/${id}/trash`, { method: "POST" }),
  restoreFolder: (id: string) => request<RestoreResultDTO>(`/api/folders/${id}/restore`, { method: "POST" }),
  putFolderCover: (id: string, image: Blob) =>
    signedUploadsEnabled()
      ? signedUpload<{ folder: FolderDTO }>(image, { purpose: "cover", folderId: id }).then((r) => r.folder)
      : request<FolderDTO>(`/api/folders/${id}/cover`, { method: "PUT", body: image, headers: { "Content-Type": image.type } }),
  deleteFolderCover: (id: string) => request<FolderDTO>(`/api/folders/${id}/cover`, { method: "DELETE" }),

  trash: () => request<TrashDTO>("/api/trash", { cache: "no-store" }),
  emptyTrash: () => request<FolderDeleteResultDTO>("/api/trash", { method: "DELETE" }),

  createDrawing: (input: { title: string; folderId: string | null; sceneData?: SceneData; imported?: boolean }) =>
    request<DrawingMetaDTO>("/api/drawings", { method: "POST", body: jsonBody(input) }),
  /** C's join route: refreshes this device's grant from a share link. Ignored (null) until it exists. */
  joinDrawing: async (id: string, shareToken: string) => {
    try {
      return await request<DrawingMetaDTO & { role: BoardRole }>(`/api/drawings/${id}/join`, { method: "POST", body: jsonBody({ shareToken }) });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 405)) return null;
      throw err;
    }
  },
  getDrawing: (id: string) => request<DrawingDTO>(`/api/drawings/${id}`, { cache: "no-store" }),
  updateDrawing: (id: string, input: { title?: string; folderId?: string | null; isFavorite?: boolean }) =>
    request<DrawingMetaDTO>(`/api/drawings/${id}`, { method: "PATCH", body: jsonBody(input) }),
  deleteDrawing: (id: string) => request<void>(`/api/drawings/${id}`, { method: "DELETE" }),
  trashDrawing: (id: string) => request<void>(`/api/drawings/${id}/trash`, { method: "POST" }),
  restoreDrawing: (id: string) => request<RestoreResultDTO>(`/api/drawings/${id}/restore`, { method: "POST" }),
  duplicateDrawing: (id: string) => request<DrawingMetaDTO>(`/api/drawings/${id}/duplicate`, { method: "POST" }),
  markOpened: (id: string) => request<DrawingMetaDTO>(`/api/drawings/${id}/open`, { method: "POST" }),

  saveScene: (id: string, input: { baseVersion: number; sceneData: SceneData; force?: boolean }) =>
    request<SaveSceneResultDTO>(`/api/drawings/${id}/scene`, { method: "PUT", body: jsonBody(input) }),
  putFile: (drawingId: string, fileId: string, blob: Blob) =>
    signedUploadsEnabled()
      ? signedUpload(blob, { purpose: "board-file", drawingId, fileId }).then(() => undefined)
      : request<void>(`/api/drawings/${drawingId}/files/${encodeURIComponent(fileId)}`, {
      method: "PUT",
      body: blob,
      headers: { "Content-Type": blob.type },
    }),
  fileUrl: (drawingId: string, fileId: string) =>
    `/api/drawings/${drawingId}/files/${encodeURIComponent(fileId)}`,
  putThumbnail: (drawingId: string, png: Blob) =>
    signedUploadsEnabled()
      ? signedUpload<{ drawing: DrawingMetaDTO }>(png, { purpose: "thumbnail", drawingId }).then((r) => r.drawing)
      : request<DrawingMetaDTO>(`/api/drawings/${drawingId}/thumbnail`, {
      method: "PUT",
      body: png,
      headers: { "Content-Type": "image/png" },
    }),
};
