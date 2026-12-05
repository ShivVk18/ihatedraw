"use client";

/**
 * Workspace engine (client side): the single source of truth for folder and
 * drawing metadata in the UI.
 *
 * Updates to existing items are optimistic: the change is applied locally at
 * once, then replaced by the server's response, or rolled back if the request
 * fails (callers surface the error). Creations wait for the server because the
 * id comes from it.
 */
import { create } from "zustand";
import { api, type FolderPatch } from "@/lib/api-client";
import { FOLDER_COLORS } from "@outpost/core/contracts";
import type {
  DrawingMetaDTO,
  FolderColor,
  FolderDTO,
  FolderIcon,
  RestoreResultDTO,
  SceneData,
  SettingsDTO,
  TrashDTO,
} from "@outpost/core/contracts";
import { childFolders, descendantFolderIds, drawingsIn, uniqueName, type DrawingMap, type FolderMap } from "./tree";

type LoadState = "idle" | "loading" | "ready" | "error";

export type DrawingPatch = { title?: string; folderId?: string | null; isFavorite?: boolean };

/** TODO(agent/infra merge): `WorkspaceSnapshotDTO["sharedWithMe"][number]` from @outpost/core. */
export type SharedBoard = DrawingMetaDTO & { role: "OWNER" | "EDITOR" | "COMMENTER" | "VIEWER" };

interface WorkspaceState {
  folders: FolderMap;
  drawings: DrawingMap;
  settings: SettingsDTO;
  trash: TrashDTO;
  loadState: LoadState;
  loadError: string | null;
  /** Bumped after mutations so the activity feed can refetch. */
  activityTick: number;
  /** Boards other devices shared with this one (C's `sharedWithMe`; empty until it lands). */
  sharedWithMe: SharedBoard[];

  load(): Promise<void>;
  loadTrash(): Promise<void>;
  renameWorkspace(name: string): Promise<void>;

  createFolder(
    parentId: string | null,
    init?: { name?: string; color?: FolderColor; icon?: FolderIcon; description?: string },
  ): Promise<FolderDTO>;
  updateFolder(id: string, patch: FolderPatch): Promise<void>;
  setFolderCover(id: string, image: Blob): Promise<void>;
  removeFolderCover(id: string): Promise<void>;
  trashFolder(id: string): Promise<void>;

  createDrawing(folderId: string | null, title?: string, sceneData?: SceneData, imported?: boolean): Promise<DrawingMetaDTO>;
  updateDrawing(id: string, patch: DrawingPatch): Promise<void>;
  duplicateDrawing(id: string): Promise<DrawingMetaDTO>;
  trashDrawing(id: string): Promise<void>;

  restore(kind: "folder" | "drawing", id: string): Promise<RestoreResultDTO>;
  deleteForever(kind: "folder" | "drawing", id: string): Promise<void>;
  emptyTrash(): Promise<void>;

  /** Local-only merge of metadata reported by the drawing engine. */
  patchDrawing(patch: Partial<DrawingMetaDTO> & { id: string }): void;
}

const indexBy = <T extends { id: string }>(items: T[]) =>
  Object.fromEntries(items.map((i) => [i.id, i])) as Record<string, T>;

const EMPTY_TRASH: TrashDTO = { folders: [], drawings: [] };

export const useWorkspace = create<WorkspaceState>()((set, get) => {
  const bump = () => set((s) => ({ activityTick: s.activityTick + 1 }));
  const putFolder = (f: FolderDTO) => set((s) => ({ folders: { ...s.folders, [f.id]: f } }));
  const putDrawing = (d: DrawingMetaDTO) => set((s) => ({ drawings: { ...s.drawings, [d.id]: d } }));
  const refreshTrash = () => void get().loadTrash();

  /**
   * Applies `next` immediately, then confirms with the server. On failure the
   * previous value is restored, unless something newer replaced ours already.
   */
  async function optimistic<T extends { id: string }>(
    map: "folders" | "drawings",
    id: string,
    patch: Partial<T>,
    request: () => Promise<T>,
  ): Promise<void> {
    const prev = get()[map][id] as unknown as T | undefined;
    if (!prev) return;
    const next = { ...prev, ...patch };
    set((s) => ({ [map]: { ...s[map], [id]: next } }) as Partial<WorkspaceState>);
    try {
      const confirmed = await request();
      set((s) => ({ [map]: { ...s[map], [id]: confirmed } }) as Partial<WorkspaceState>);
      bump();
    } catch (err) {
      set((s) => (s[map][id] === (next as unknown) ? ({ [map]: { ...s[map], [id]: prev } } as Partial<WorkspaceState>) : s));
      throw err;
    }
  }

  /** Removes items from the live maps and returns a function that puts them back. */
  function detach(folderIds: string[], drawingIds: string[]): () => void {
    const { folders, drawings } = get();
    const removedFolders = folderIds.map((id) => folders[id]).filter(Boolean);
    const removedDrawings = drawingIds.map((id) => drawings[id]).filter(Boolean);
    set((s) => {
      const f = { ...s.folders };
      const d = { ...s.drawings };
      for (const id of folderIds) delete f[id];
      for (const id of drawingIds) delete d[id];
      return { folders: f, drawings: d };
    });
    return () =>
      set((s) => ({
        folders: { ...s.folders, ...indexBy(removedFolders) },
        drawings: { ...s.drawings, ...indexBy(removedDrawings) },
      }));
  }

  return {
    folders: {},
    drawings: {},
    settings: { workspaceName: "My Workspace" },
    trash: EMPTY_TRASH,
    loadState: "idle",
    loadError: null,
    activityTick: 0,
    sharedWithMe: [],

    async load() {
      if (get().loadState === "loading") return;
      set({ loadState: "loading", loadError: null });
      try {
        const [snap, trash] = await Promise.all([api.workspace(), api.trash().catch(() => EMPTY_TRASH)]);
        set({
          folders: indexBy(snap.folders),
          drawings: indexBy(snap.drawings),
          settings: snap.settings,
          sharedWithMe: (snap as { sharedWithMe?: SharedBoard[] }).sharedWithMe ?? [],
          trash,
          loadState: "ready",
        });
      } catch (err) {
        set({ loadState: "error", loadError: err instanceof Error ? err.message : "Failed to load workspace" });
      }
    },

    async loadTrash() {
      try {
        set({ trash: await api.trash() });
      } catch {
        /* the trash view shows stale data until the next successful refresh */
      }
    },

    async renameWorkspace(name) {
      const prev = get().settings;
      set({ settings: { ...prev, workspaceName: name } });
      try {
        set({ settings: await api.updateSettings({ workspaceName: name }) });
      } catch (err) {
        set({ settings: prev });
        throw err;
      }
    },

    /* ---------------------------------------------------------------- folders */

    async createFolder(parentId, init = {}) {
      const siblings = childFolders(get().folders, parentId).map((f) => f.name);
      // New folders get the next colour of the palette (skipping neutral
      // "stone"), so a fresh workspace is easy to scan; users can change it.
      const palette = FOLDER_COLORS.filter((c) => c !== "stone");
      const folder = await api.createFolder({
        parentId,
        name: init.name ?? uniqueName("New folder", siblings),
        color: init.color ?? palette[Object.keys(get().folders).length % palette.length],
        icon: init.icon,
        description: init.description,
      });
      putFolder(folder);
      bump();
      return folder;
    },

    updateFolder(id, patch) {
      return optimistic<FolderDTO>("folders", id, patch as Partial<FolderDTO>, () => api.updateFolder(id, patch));
    },

    async setFolderCover(id, image) {
      putFolder(await api.putFolderCover(id, image));
    },
    async removeFolderCover(id) {
      const prev = get().folders[id];
      if (prev) putFolder({ ...prev, coverUrl: null });
      try {
        putFolder(await api.deleteFolderCover(id));
      } catch (err) {
        if (prev) putFolder(prev);
        throw err;
      }
    },

    async trashFolder(id) {
      const { folders, drawings } = get();
      const folderIds = [id, ...descendantFolderIds(folders, id)];
      const inside = new Set(folderIds);
      const drawingIds = Object.values(drawings)
        .filter((d) => d.folderId && inside.has(d.folderId))
        .map((d) => d.id);
      const undo = detach(folderIds, drawingIds);
      try {
        await api.trashFolder(id);
        bump();
        refreshTrash();
      } catch (err) {
        undo();
        throw err;
      }
    },

    /* --------------------------------------------------------------- drawings */

    async createDrawing(folderId, title, sceneData, imported) {
      const siblings = drawingsIn(get().drawings, folderId).map((d) => d.title);
      const drawing = await api.createDrawing({
        folderId,
        title: title ?? uniqueName("Untitled drawing", siblings),
        sceneData,
        imported,
      });
      putDrawing(drawing);
      bump();
      return drawing;
    },

    updateDrawing(id, patch) {
      return optimistic<DrawingMetaDTO>("drawings", id, patch, () => api.updateDrawing(id, patch));
    },

    async duplicateDrawing(id) {
      const copy = await api.duplicateDrawing(id);
      putDrawing(copy);
      bump();
      return copy;
    },

    async trashDrawing(id) {
      const undo = detach([], [id]);
      try {
        await api.trashDrawing(id);
        bump();
        refreshTrash();
      } catch (err) {
        undo();
        throw err;
      }
    },

    /* ------------------------------------------------------------------ trash */

    async restore(kind, id) {
      const prevTrash = get().trash;
      set({
        trash: {
          folders: prevTrash.folders.filter((f) => !(kind === "folder" && f.id === id)),
          drawings: prevTrash.drawings.filter((d) => !(kind === "drawing" && d.id === id)),
        },
      });
      try {
        const res = kind === "folder" ? await api.restoreFolder(id) : await api.restoreDrawing(id);
        set((s) => ({
          folders: { ...s.folders, ...indexBy(res.folders) },
          drawings: { ...s.drawings, ...indexBy(res.drawings) },
        }));
        bump();
        refreshTrash();
        return res;
      } catch (err) {
        set({ trash: prevTrash });
        throw err;
      }
    },

    async deleteForever(kind, id) {
      const prevTrash = get().trash;
      set({
        trash: {
          folders: prevTrash.folders.filter((f) => !(kind === "folder" && f.id === id)),
          drawings: prevTrash.drawings.filter((d) => !(kind === "drawing" && d.id === id)),
        },
      });
      try {
        if (kind === "folder") await api.deleteFolder(id, true);
        else await api.deleteDrawing(id);
        bump();
        refreshTrash();
      } catch (err) {
        set({ trash: prevTrash });
        throw err;
      }
    },

    async emptyTrash() {
      const prevTrash = get().trash;
      set({ trash: EMPTY_TRASH });
      try {
        await api.emptyTrash();
        bump();
      } catch (err) {
        set({ trash: prevTrash });
        throw err;
      }
    },

    patchDrawing(patch) {
      set((s) => {
        const current = s.drawings[patch.id];
        if (!current) return s;
        return { drawings: { ...s.drawings, [patch.id]: { ...current, ...patch } } };
      });
    },
  };
});
