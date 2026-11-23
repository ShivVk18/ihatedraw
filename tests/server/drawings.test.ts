import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/server/errors";
import { createFolder } from "@/server/services/folders";
import {
  createDrawing,
  deleteDrawing,
  duplicateDrawing,
  getDrawing,
  getDrawingFile,
  getThumbnail,
  listDrawings,
  markDrawingOpened,
  putDrawingFile,
  putThumbnail,
  saveScene,
  updateDrawing,
} from "@/server/services/drawings";
import { blobKeys, getBlobStore } from "@/server/storage/blob-store";
import type { SceneData } from "@/lib/contracts";
import { resetWorkspace } from "../support/db";

let me: string;
beforeEach(async () => {
  me = await resetWorkspace();
});

const scene = (n: number): SceneData => ({
  elements: Array.from({ length: n }, (_, i) => ({ id: `el-${i}`, type: "rectangle", x: i, y: i })),
  appState: { viewBackgroundColor: "#ffffff" },
});

describe("drawings", () => {
  it("creates a drawing in a folder and reopens it with the same scene", async () => {
    const folder = await createFolder(me, { name: "Projects", parentId: null });
    const d = await createDrawing(me, { title: "Architecture", folderId: folder.id });
    expect(d.version).toBe(1);

    const saved = await saveScene(me, d.id, { baseVersion: 1, sceneData: scene(3) });
    expect(saved.version).toBe(2);

    const reopened = await getDrawing(me, d.id);
    expect(reopened.folderId).toBe(folder.id);
    expect(reopened.sceneData).toEqual(scene(3));
    expect(reopened.version).toBe(2);
  });

  it("renames, stars and moves drawings between folders", async () => {
    const a = await createFolder(me, { name: "A", parentId: null });
    const b = await createFolder(me, { name: "B", parentId: null });
    const d = await createDrawing(me, { title: "Draft", folderId: a.id });

    const before = await getDrawing(me, d.id);
    const starred = await updateDrawing(me, d.id, { isFavorite: true });
    expect(starred.isFavorite).toBe(true);
    expect(starred.updatedAt).toBe(before.updatedAt); // starring isn't an edit

    const moved = await updateDrawing(me, d.id, { folderId: b.id, title: "Final" });
    expect(moved).toMatchObject({ folderId: b.id, title: "Final" });

    expect((await updateDrawing(me, d.id, { folderId: null })).folderId).toBeNull();
    await expect(updateDrawing(me, d.id, { folderId: "missing" })).rejects.toBeInstanceOf(AppError);
  });

  it("rejects a stale save so newer content is never overwritten", async () => {
    const d = await createDrawing(me, { title: "x", folderId: null });
    await saveScene(me, d.id, { baseVersion: 1, sceneData: scene(5) });

    const err = await saveScene(me, d.id, { baseVersion: 1, sceneData: scene(1) }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("VERSION_CONFLICT");
    expect((err as AppError).details).toEqual({ currentVersion: 2 });
    expect((await getDrawing(me, d.id)).sceneData.elements).toHaveLength(5);

    // An explicit overwrite is allowed.
    const forced = await saveScene(me, d.id, { baseVersion: 1, sceneData: scene(1), force: true });
    expect(forced.version).toBe(3);
    expect((await getDrawing(me, d.id)).sceneData.elements).toHaveLength(1);
  });

  it("lets exactly one of several concurrent saves with the same base version win", async () => {
    const d = await createDrawing(me, { title: "x", folderId: null });
    const results = await Promise.allSettled(
      [1, 2, 3, 4, 5].map((n) => saveScene(me, d.id, { baseVersion: 1, sceneData: scene(n) })),
    );
    const ok = results.filter((r) => r.status === "fulfilled");
    expect(ok).toHaveLength(1);
    expect((await getDrawing(me, d.id)).version).toBe(2);
  });

  it("stores binary files outside Postgres and duplicates them", async () => {
    const d = await createDrawing(me, { title: "img", folderId: null });
    const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    await putDrawingFile(me, d.id, { fileId: "abc123", mimeType: "image/png", bytes });
    await putDrawingFile(me, d.id, { fileId: "abc123", mimeType: "image/png", bytes }); // idempotent
    await putThumbnail(me, d.id, new Uint8Array([1, 2, 3]));

    const loaded = await getDrawing(me, d.id);
    expect(loaded.fileIds).toEqual(["abc123"]);
    expect(loaded.thumbnailUrl).toMatch(/^\/api\/drawings\/.+\/thumbnail\?v=/);
    const file = await getDrawingFile(me, d.id, "abc123");
    expect(file.mimeType).toBe("image/png");
    expect(new Uint8Array(file.bytes)).toEqual(bytes);

    const copy = await duplicateDrawing(me, d.id);
    expect(copy.title).toBe("img (copy)");
    expect(copy.id).not.toBe(d.id);
    expect(new Uint8Array((await getDrawingFile(me, copy.id, "abc123")).bytes)).toEqual(bytes);
    expect(await getThumbnail(me, copy.id)).toBeDefined();

    // Deleting the original leaves the copy's blobs intact.
    await deleteDrawing(me, d.id);
    expect(await getBlobStore().get(blobKeys.file(d.id, "abc123"))).toBeNull();
    expect(new Uint8Array((await getDrawingFile(me, copy.id, "abc123")).bytes)).toEqual(bytes);
    expect((await listDrawings(me)).map((x) => x.id)).toEqual([copy.id]);
  });

  it("tracks last opened without changing last modified", async () => {
    const d = await createDrawing(me, { title: "x", folderId: null });
    const opened = await markDrawingOpened(me, d.id);
    expect(opened.lastOpenedAt).not.toBeNull();
    expect(opened.updatedAt).toBe(d.updatedAt);
  });

  it("imports a drawing with a scene", async () => {
    const d = await createDrawing(me, { title: "Imported", folderId: null, sceneData: scene(2), imported: true });
    expect((await getDrawing(me, d.id)).sceneData).toEqual(scene(2));
  });
});
