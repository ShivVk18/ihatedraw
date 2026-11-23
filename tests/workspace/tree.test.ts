import { describe, expect, it } from "vitest";
import type { DrawingMetaDTO, FolderDTO } from "@/lib/contracts";
import {
  canMoveFolder,
  childFolders,
  folderPath,
  searchWorkspace,
  subtreeCounts,
  uniqueName,
  type DrawingMap,
  type FolderMap,
} from "@/workspace/tree";

const ts = "2026-01-01T00:00:00.000Z";
const folder = (id: string, name: string, parentId: string | null): FolderDTO => ({
  id, name, parentId, description: "", color: "stone", icon: "folder", isPinned: false, coverUrl: null, createdAt: ts, updatedAt: ts,
});
const drawing = (id: string, title: string, folderId: string | null): DrawingMetaDTO => ({
  id, title, folderId, version: 1, isFavorite: false, thumbnailUrl: null, lastOpenedAt: null, createdAt: ts, updatedAt: ts,
});

// sys/ { url/ { arch, db }, chat/ }, projects/
const folders: FolderMap = Object.fromEntries(
  [folder("sys", "System Design", null), folder("url", "URL Shortener", "sys"), folder("chat", "Chat Application", "sys"), folder("proj", "Projects", null)].map((f) => [f.id, f]),
);
const drawings: DrawingMap = Object.fromEntries(
  [drawing("arch", "Architecture", "url"), drawing("db", "Database Design", "url"), drawing("loose", "Scratch", null)].map((d) => [d.id, d]),
);

describe("tree helpers", () => {
  it("lists children sorted naturally", () => {
    expect(childFolders(folders, "sys").map((f) => f.name)).toEqual(["Chat Application", "URL Shortener"]);
    expect(childFolders(folders, null).map((f) => f.id)).toEqual(["proj", "sys"]);
  });

  it("builds breadcrumb paths root-first", () => {
    expect(folderPath(folders, "url").map((f) => f.id)).toEqual(["sys", "url"]);
    expect(folderPath(folders, null)).toEqual([]);
  });

  it("validates folder moves", () => {
    expect(canMoveFolder(folders, "sys", "url")).toBe(false); // into own descendant
    expect(canMoveFolder(folders, "sys", "sys")).toBe(false); // into itself
    expect(canMoveFolder(folders, "url", "sys")).toBe(false); // already there
    expect(canMoveFolder(folders, "url", "proj")).toBe(true);
    expect(canMoveFolder(folders, "url", null)).toBe(true);
    expect(canMoveFolder(folders, "sys", null)).toBe(false); // already at root
  });

  it("counts a subtree for delete confirmation", () => {
    expect(subtreeCounts(folders, drawings, "sys")).toEqual({ folderCount: 2, drawingCount: 2 });
    expect(subtreeCounts(folders, drawings, "proj")).toEqual({ folderCount: 0, drawingCount: 0 });
  });

  it("generates unique default names", () => {
    expect(uniqueName("New folder", [])).toBe("New folder");
    expect(uniqueName("New folder", ["new folder", "New folder 2"])).toBe("New folder 3");
  });

  it("ranks search results and reports locations", () => {
    const hits = searchWorkspace(folders, drawings, "arch");
    expect(hits[0]).toMatchObject({ kind: "drawing", id: "arch", location: "System Design / URL Shortener" });
    expect(searchWorkspace(folders, drawings, "design").map((h) => h.id)).toEqual(["db", "sys"]);
    expect(searchWorkspace(folders, drawings, "  ")).toEqual([]);
  });
});

describe("folder summaries & sorting", () => {
  it("summarises a subtree: counts, newest change and previews", async () => {
    const { folderSummary, sortDrawings } = await import("@/workspace/tree");
    const d = (id: string, folderId: string, updatedAt: string, thumb: string | null): DrawingMetaDTO => ({
      ...drawing(id, id, folderId), updatedAt, thumbnailUrl: thumb,
    });
    const ds: DrawingMap = Object.fromEntries(
      [d("a", "url", "2026-03-01T00:00:00.000Z", "/a.png"), d("b", "chat", "2026-05-01T00:00:00.000Z", null), d("c", "sys", "2026-02-01T00:00:00.000Z", "/c.png")].map((x) => [x.id, x]),
    );
    const s = folderSummary(folders, ds, "sys");
    expect(s).toEqual({ folderCount: 2, drawingCount: 3, lastModified: "2026-05-01T00:00:00.000Z", previews: ["/a.png", "/c.png"] });
    expect(sortDrawings(Object.values(ds), "updated").map((x) => x.id)).toEqual(["b", "a", "c"]);
    expect(sortDrawings(Object.values(ds), "name").map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
});
