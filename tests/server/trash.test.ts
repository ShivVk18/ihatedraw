import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/server/errors";
import {
  createFolder,
  getFolderCover,
  listFolders,
  removeFolderCover,
  restoreFolder,
  setFolderCover,
  trashFolder,
  updateFolder,
} from "@/server/services/folders";
import { createDrawing, getDrawing, listDrawings, restoreDrawing, trashDrawing, updateDrawing } from "@/server/services/drawings";
import { emptyTrash, listTrash } from "@/server/services/trash";
import { getSettings, updateSettings } from "@/server/services/user";
import { listActivity } from "@/server/services/activity";
import { resetWorkspace } from "../support/db";

let me: string;
beforeEach(async () => {
  me = await resetWorkspace();
});

async function expectStatus(p: Promise<unknown>, status: number) {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).status).toBe(status);
}

describe("folder appearance", () => {
  it("stores description, colour, icon and pin state", async () => {
    const f = await createFolder(me, { name: "Research", parentId: null, color: "teal", icon: "flask" });
    expect(f).toMatchObject({ color: "teal", icon: "flask", description: "", isPinned: false, coverUrl: null });
    const updated = await updateFolder(me, f.id, { description: "  Papers & notes ", isPinned: true });
    expect(updated).toMatchObject({ description: "  Papers & notes ", isPinned: true });
  });

  it("pinning does not change last-modified", async () => {
    const f = await createFolder(me, { name: "A", parentId: null });
    const pinned = await updateFolder(me, f.id, { isPinned: true });
    expect(pinned.updatedAt).toBe(f.updatedAt);
  });

  it("stores and replaces a cover image outside Postgres", async () => {
    const f = await createFolder(me, { name: "Covered", parentId: null });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const withCover = await setFolderCover(me, f.id, { mimeType: "image/png", bytes: png });
    expect(withCover.coverUrl).toMatch(new RegExp(`^/api/folders/${f.id}/cover\\?v=`));
    const stored = await getFolderCover(me, f.id);
    expect(stored.mimeType).toBe("image/png");
    expect(new Uint8Array(stored.bytes)).toEqual(png);

    await expectStatus(setFolderCover(me, f.id, { mimeType: "text/html", bytes: png }), 415);
    expect((await removeFolderCover(me, f.id)).coverUrl).toBeNull();
    await expectStatus(getFolderCover(me, f.id), 404);
  });
});

describe("trash", () => {
  it("hides a trashed folder's whole subtree and restores it intact", async () => {
    const root = await createFolder(me, { name: "Root", parentId: null });
    const sub = await createFolder(me, { name: "Sub", parentId: root.id });
    const inner = await createDrawing(me, { title: "Inner", folderId: sub.id });
    const outside = await createDrawing(me, { title: "Outside", folderId: null });

    const res = await trashFolder(me, root.id);
    expect(res.deletedFolderIds.sort()).toEqual([root.id, sub.id].sort());
    expect(res.deletedDrawingIds).toEqual([inner.id]);
    expect(await listFolders(me)).toHaveLength(0);
    expect((await listDrawings(me)).map((d) => d.id)).toEqual([outside.id]);
    expect((await getDrawing(me, inner.id)).inTrash).toBe(true);

    const trash = await listTrash(me);
    expect(trash.folders).toHaveLength(1);
    expect(trash.folders[0]).toMatchObject({ id: root.id, folderCount: 1, drawingCount: 1 });

    // Nothing can be created or moved into a trashed folder.
    await expectStatus(createDrawing(me, { title: "x", folderId: sub.id }), 404);
    await expectStatus(updateDrawing(me, outside.id, { folderId: sub.id }), 404);

    const restored = await restoreFolder(me, root.id);
    expect(restored.movedToRoot).toBe(false);
    expect(restored.folders.map((f) => f.id).sort()).toEqual([root.id, sub.id].sort());
    expect(restored.drawings.map((d) => d.id)).toEqual([inner.id]);
    expect(await listFolders(me)).toHaveLength(2);
    expect((await listTrash(me)).folders).toHaveLength(0);

    const types = (await listActivity(me)).map((a) => a.type);
    expect(types).toContain("FOLDER_TRASHED");
    expect(types).toContain("FOLDER_RESTORED");
  });

  it("restores a drawing to the root when its folder is still in the trash", async () => {
    const folder = await createFolder(me, { name: "F", parentId: null });
    const d = await createDrawing(me, { title: "D", folderId: folder.id });
    await trashDrawing(me, d.id);
    await trashFolder(me, folder.id);

    const res = await restoreDrawing(me, d.id);
    expect(res.movedToRoot).toBe(true);
    expect(res.drawings[0].folderId).toBeNull();
    expect((await listDrawings(me)).map((x) => x.id)).toEqual([d.id]);
  });

  it("trashing keeps last-modified and restoring twice is a 404", async () => {
    const d = await createDrawing(me, { title: "D", folderId: null });
    await trashDrawing(me, d.id);
    const res = await restoreDrawing(me, d.id);
    expect(res.drawings[0].updatedAt).toBe(d.updatedAt);
    await expectStatus(restoreDrawing(me, d.id), 404);
  });

  it("empties the trash permanently, including trashed folders' contents", async () => {
    const folder = await createFolder(me, { name: "F", parentId: null });
    await createDrawing(me, { title: "In folder", folderId: folder.id });
    const loose = await createDrawing(me, { title: "Loose", folderId: null });
    const keep = await createDrawing(me, { title: "Keep", folderId: null });
    await trashFolder(me, folder.id);
    await trashDrawing(me, loose.id);

    const res = await emptyTrash(me);
    expect(res.deletedFolderIds).toEqual([folder.id]);
    expect(res.deletedDrawingIds).toHaveLength(2);
    expect(await listTrash(me)).toEqual({ folders: [], drawings: [] });
    expect((await listDrawings(me)).map((d) => d.id)).toEqual([keep.id]);
    await expectStatus(getDrawing(me, loose.id), 404);
  });
});

describe("settings", () => {
  it("renames the workspace", async () => {
    expect((await getSettings(me)).workspaceName).toBe("My Workspace");
    expect((await updateSettings(me, { workspaceName: "Studio" })).workspaceName).toBe("Studio");
    await updateSettings(me, { workspaceName: "My Workspace" });
  });
});
