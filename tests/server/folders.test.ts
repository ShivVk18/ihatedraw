import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { AppError } from "@/server/errors";
import { createFolder, deleteFolder, listFolders, updateFolder } from "@/server/services/folders";
import { createDrawing, listDrawings } from "@/server/services/drawings";
import { listActivity } from "@/server/services/activity";
import { resetWorkspace } from "../support/db";

let me: string;
beforeEach(async () => {
  me = await resetWorkspace();
});

async function expectAppError(p: Promise<unknown>, status: number, code?: string) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).status).toBe(status);
  if (code) expect((err as AppError).code).toBe(code);
  return err as AppError;
}

describe("folders", () => {
  it("creates nested folders", async () => {
    const sys = await createFolder(me, { name: "System Design", parentId: null });
    const url = await createFolder(me, { name: "URL Shortener", parentId: sys.id });
    const deep = await createFolder(me, { name: "Notes", parentId: url.id });

    const all = await listFolders(me);
    expect(all).toHaveLength(3);
    expect(all.find((f) => f.id === deep.id)?.parentId).toBe(url.id);
    expect(all.find((f) => f.id === url.id)?.parentId).toBe(sys.id);
  });

  it("rejects a missing parent", async () => {
    await expectAppError(createFolder(me, { name: "x", parentId: "nope" }), 404);
  });

  it("renames a folder and logs activity", async () => {
    const f = await createFolder(me, { name: "Old", parentId: null });
    const renamed = await updateFolder(me, f.id, { name: "New" });
    expect(renamed.name).toBe("New");
    const activity = await listActivity(me);
    expect(activity[0]).toMatchObject({ type: "FOLDER_RENAMED", targetName: "New" });
  });

  it("moves folders between parents and to the root", async () => {
    const a = await createFolder(me, { name: "A", parentId: null });
    const b = await createFolder(me, { name: "B", parentId: null });
    const child = await createFolder(me, { name: "Child", parentId: a.id });

    expect((await updateFolder(me, child.id, { parentId: b.id })).parentId).toBe(b.id);
    expect((await updateFolder(me, child.id, { parentId: null })).parentId).toBeNull();
  });

  it("refuses to move a folder into itself or a descendant", async () => {
    const a = await createFolder(me, { name: "A", parentId: null });
    const b = await createFolder(me, { name: "B", parentId: a.id });
    const c = await createFolder(me, { name: "C", parentId: b.id });

    await expectAppError(updateFolder(me, a.id, { parentId: a.id }), 400);
    await expectAppError(updateFolder(me, a.id, { parentId: c.id }), 400);
    const stored = await db.folder.findUniqueOrThrow({ where: { id: a.id } });
    expect(stored.parentId).toBeNull();
  });

  it("never creates a cycle under concurrent cross-moves", async () => {
    const a = await createFolder(me, { name: "A", parentId: null });
    const b = await createFolder(me, { name: "B", parentId: null });
    const results = await Promise.allSettled([
      updateFolder(me, a.id, { parentId: b.id }),
      updateFolder(me, b.id, { parentId: a.id }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const [fa, fb] = await Promise.all([
      db.folder.findUniqueOrThrow({ where: { id: a.id } }),
      db.folder.findUniqueOrThrow({ where: { id: b.id } }),
    ]);
    expect(fa.parentId === b.id && fb.parentId === a.id).toBe(false);
  });

  it("deletes an empty folder without confirmation", async () => {
    const f = await createFolder(me, { name: "Empty", parentId: null });
    const res = await deleteFolder(me, f.id, { recursive: false });
    expect(res.deletedFolderIds).toEqual([f.id]);
    expect(await listFolders(me)).toHaveLength(0);
  });

  it("requires recursive=true to delete a non-empty tree, then deletes everything", async () => {
    const root = await createFolder(me, { name: "Root", parentId: null });
    const sub = await createFolder(me, { name: "Sub", parentId: root.id });
    await createDrawing(me, { title: "d1", folderId: root.id });
    await createDrawing(me, { title: "d2", folderId: sub.id });
    const keep = await createDrawing(me, { title: "keep", folderId: null });

    const err = await expectAppError(deleteFolder(me, root.id, { recursive: false }), 409, "FOLDER_NOT_EMPTY");
    expect(err.details).toEqual({ folderCount: 1, drawingCount: 2 });
    expect(await listFolders(me)).toHaveLength(2);

    const res = await deleteFolder(me, root.id, { recursive: true });
    expect(res.deletedFolderIds.sort()).toEqual([root.id, sub.id].sort());
    expect(res.deletedDrawingIds).toHaveLength(2);
    expect(await listFolders(me)).toHaveLength(0);
    expect((await listDrawings(me)).map((d) => d.id)).toEqual([keep.id]);
  });
});
