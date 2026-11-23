"use client";

/**
 * User-facing workspace actions: wrap store mutations with navigation,
 * toasts and error handling so every menu, shortcut, palette command and drag
 * behaves identically.
 */
import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ApiError, api, type FolderPatch } from "@/lib/api-client";
import { ALLOWED_COVER_MIME_TYPES, MAX_COVER_BYTES } from "@/lib/contracts";
import { parseExcalidrawFile } from "@/drawing/io";
import { uploadNewFiles } from "@/drawing/files";
import { useWorkspace } from "./store";
import { useUi, type Surface } from "./ui-store";
import { folderPath } from "./tree";

export const drawingHref = (id: string) => `/d/${id}`;
export const folderHref = (id: string | null) => (id ? `/folders/${id}` : "/");

function errorMessage(err: unknown): string {
  if (err instanceof ApiError || err instanceof Error) return err.message;
  return "Something went wrong";
}

/** The explorer tree is hidden below the md breakpoint or when the sidebar is collapsed. */
const primarySurface = (): Surface => {
  if (typeof window === "undefined") return "grid";
  const desktop = window.matchMedia("(min-width: 768px)").matches;
  return desktop && !useUi.getState().sidebarCollapsed ? "tree" : "grid";
};

export function reportError(err: unknown, context?: string) {
  toast.error(context ?? "Something went wrong", { description: errorMessage(err) });
}

export function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
}

export function useWorkspaceActions() {
  const router = useRouter();

  return useMemo(() => {
    const ws = () => useWorkspace.getState();
    const ui = () => useUi.getState();
    const nameOf = (kind: "folder" | "drawing", id: string) =>
      (kind === "folder" ? ws().folders[id]?.name : ws().drawings[id]?.title) ?? "";

    const revealFolder = (folderId: string | null) => {
      if (!folderId) return;
      ui().expandPath(folderPath(ws().folders, folderId).map((f) => f.id));
    };

    const actions = {
      async newFolder(parentId: string | null, surface?: Surface) {
        try {
          const folder = await ws().createFolder(parentId);
          revealFolder(parentId);
          ui().setRenaming({ id: folder.id, surface: surface ?? primarySurface() });
          return folder;
        } catch (err) {
          reportError(err, "Couldn’t create folder");
          return null;
        }
      },

      async newDrawing(folderId: string | null, open = true) {
        try {
          const drawing = await ws().createDrawing(folderId);
          revealFolder(folderId);
          if (open) router.push(drawingHref(drawing.id));
          else ui().setRenaming({ id: drawing.id, surface: primarySurface() });
          return drawing;
        } catch (err) {
          reportError(err, "Couldn’t create drawing");
          return null;
        }
      },

      async rename(kind: "folder" | "drawing", id: string, name: string) {
        const trimmed = name.trim();
        if (!trimmed || trimmed === nameOf(kind, id)) return;
        try {
          if (kind === "folder") await ws().updateFolder(id, { name: trimmed });
          else await ws().updateDrawing(id, { title: trimmed });
        } catch (err) {
          reportError(err, "Rename failed");
        }
      },

      async move(kind: "folder" | "drawing", id: string, targetFolderId: string | null) {
        const name = nameOf(kind, id);
        const from = kind === "folder" ? ws().folders[id]?.parentId ?? null : ws().drawings[id]?.folderId ?? null;
        const dest = targetFolderId ? ws().folders[targetFolderId]?.name : "Workspace";
        try {
          const req =
            kind === "folder"
              ? ws().updateFolder(id, { parentId: targetFolderId })
              : ws().updateDrawing(id, { folderId: targetFolderId });
          revealFolder(targetFolderId);
          await req;
          toast.success(`Moved “${name}” to ${dest}`, {
            action: { label: "Undo", onClick: () => void actions.move(kind, id, from) },
          });
        } catch (err) {
          reportError(err, "Move failed");
        }
      },

      async updateFolder(id: string, patch: FolderPatch) {
        try {
          await ws().updateFolder(id, patch);
        } catch (err) {
          reportError(err, "Couldn’t update folder");
        }
      },

      async togglePin(id: string) {
        const f = ws().folders[id];
        if (!f) return;
        try {
          await ws().updateFolder(id, { isPinned: !f.isPinned });
          toast(f.isPinned ? `Unpinned “${f.name}”` : `Pinned “${f.name}” to Home`);
        } catch (err) {
          reportError(err, "Couldn’t update folder");
        }
      },

      async toggleFavorite(id: string) {
        const d = ws().drawings[id];
        if (!d) return;
        try {
          await ws().updateDrawing(id, { isFavorite: !d.isFavorite });
        } catch (err) {
          reportError(err, "Couldn’t update favorites");
        }
      },

      async chooseCover(folderId: string) {
        const [file] = await pickFiles(ALLOWED_COVER_MIME_TYPES.join(","), false);
        if (!file) return;
        if (file.size > MAX_COVER_BYTES) {
          toast.error("That image is too large", { description: "Covers can be up to 5 MB." });
          return;
        }
        const id = toast.loading("Uploading cover…");
        try {
          await ws().setFolderCover(folderId, file);
          toast.success("Cover updated", { id });
        } catch (err) {
          toast.error("Couldn’t upload cover", { id, description: errorMessage(err) });
        }
      },

      async removeCover(folderId: string) {
        try {
          await ws().removeFolderCover(folderId);
        } catch (err) {
          reportError(err, "Couldn’t remove cover");
        }
      },

      async duplicate(id: string) {
        try {
          const copy = await ws().duplicateDrawing(id);
          toast.success(`Created “${copy.title}”`, {
            action: { label: "Open", onClick: () => router.push(drawingHref(copy.id)) },
          });
        } catch (err) {
          reportError(err, "Duplicate failed");
        }
      },

      /** Moves an item to the trash, with an Undo toast. */
      async trash(kind: "folder" | "drawing", id: string, currentPath?: string) {
        const name = nameOf(kind, id);
        const fallback =
          kind === "folder" ? (ws().folders[id]?.parentId ?? null) : (ws().drawings[id]?.folderId ?? null);
        try {
          if (kind === "folder") await ws().trashFolder(id);
          else await ws().trashDrawing(id);
          // If the page we're on just went to the trash, go to the closest surviving parent.
          const [, segment, segmentId = ""] = (currentPath ?? "").split("/");
          const gone =
            (segment === "folders" && !ws().folders[segmentId]) || (segment === "d" && !ws().drawings[segmentId]);
          if (gone) router.push(folderHref(fallback && ws().folders[fallback] ? fallback : null));
          toast(`Moved “${name}” to trash`, {
            action: { label: "Undo", onClick: () => void actions.restore(kind, id, { quiet: true }) },
          });
        } catch (err) {
          reportError(err, "Couldn’t move to trash");
        }
      },

      async restore(kind: "folder" | "drawing", id: string, opts: { quiet?: boolean } = {}) {
        try {
          const res = await ws().restore(kind, id);
          const restoredName =
            kind === "folder" ? res.folders.find((f) => f.id === id)?.name : res.drawings.find((d) => d.id === id)?.title;
          if (res.movedToRoot) toast(`Restored “${restoredName}” to Workspace`, { description: "Its original folder is in the trash." });
          else if (!opts.quiet) toast.success(`Restored “${restoredName}”`);
        } catch (err) {
          reportError(err, "Restore failed");
        }
      },

      /** Permanent; callers must have confirmed with the user. */
      async deleteForever(kind: "folder" | "drawing", id: string) {
        try {
          await ws().deleteForever(kind, id);
          toast("Deleted permanently");
        } catch (err) {
          reportError(err, "Delete failed");
        }
      },

      async emptyTrash() {
        try {
          await ws().emptyTrash();
          toast("Trash emptied");
        } catch (err) {
          reportError(err, "Couldn’t empty trash");
        }
      },

      async importFiles(folderId: string | null) {
        const files = await pickFiles(".excalidraw,.json,application/json,image/png,image/svg+xml");
        let last: string | null = null;
        for (const file of files) {
          const toastId = toast.loading(`Importing ${file.name}…`);
          let createdId: string | null = null;
          try {
            const parsed = await parseExcalidrawFile(file);
            const drawing = await ws().createDrawing(folderId, parsed.title, parsed.sceneData, true);
            createdId = drawing.id;
            await uploadNewFiles(drawing.id, parsed.files, new Set());
            last = drawing.id;
            toast.success(`Imported “${drawing.title}”`, { id: toastId });
          } catch (err) {
            // Don't leave a drawing behind whose images failed to upload.
            if (createdId) await api.deleteDrawing(createdId).catch(() => undefined);
            if (createdId) useWorkspace.setState((s) => {
              const drawings = { ...s.drawings };
              delete drawings[createdId!];
              return { drawings };
            });
            toast.error(`Could not import ${file.name}`, { id: toastId, description: errorMessage(err) });
          }
        }
        revealFolder(folderId);
        if (files.length === 1 && last) router.push(drawingHref(last));
      },

      async renameWorkspace(name: string) {
        const trimmed = name.trim();
        if (!trimmed || trimmed === ws().settings.workspaceName) return;
        try {
          await ws().renameWorkspace(trimmed);
        } catch (err) {
          reportError(err, "Couldn’t rename workspace");
        }
      },

      navigate(href: string) {
        router.push(href);
      },
      openDrawing(id: string) {
        router.push(drawingHref(id));
      },
      openFolder(id: string | null) {
        revealFolder(id);
        router.push(folderHref(id));
      },

      /** Used by the editor so the opened drawing appears in "Recent". */
      async markOpened(id: string) {
        try {
          ws().patchDrawing(await api.markOpened(id));
        } catch {
          /* non-critical */
        }
      },
    };
    return actions;
  }, [router]);
}

export type WorkspaceActions = ReturnType<typeof useWorkspaceActions>;
