/** Pure helpers over the folder/drawing graph (no React, no I/O). */
import type { DrawingMetaDTO, FolderDTO } from "@sketchdoc/core/contracts";

export type FolderMap = Record<string, FolderDTO>;
export type DrawingMap = Record<string, DrawingMetaDTO>;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
export const byName = (a: { name: string }, b: { name: string }) => collator.compare(a.name, b.name);
export const byTitle = (a: { title: string }, b: { title: string }) => collator.compare(a.title, b.title);

export function childFolders(folders: FolderMap, parentId: string | null): FolderDTO[] {
  return Object.values(folders).filter((f) => f.parentId === parentId).sort(byName);
}

export function drawingsIn(drawings: DrawingMap, folderId: string | null): DrawingMetaDTO[] {
  return Object.values(drawings).filter((d) => d.folderId === folderId).sort(byTitle);
}

/** Root-first chain of folders ending at `folderId` (used for breadcrumbs). */
export function folderPath(folders: FolderMap, folderId: string | null): FolderDTO[] {
  const path: FolderDTO[] = [];
  const seen = new Set<string>();
  let cur = folderId ? folders[folderId] : undefined;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    path.unshift(cur);
    cur = cur.parentId ? folders[cur.parentId] : undefined;
  }
  return path;
}

/** All descendant folder ids of `folderId` (excluding itself). */
export function descendantFolderIds(folders: FolderMap, folderId: string): Set<string> {
  const out = new Set<string>();
  const stack = [folderId];
  const all = Object.values(folders);
  while (stack.length) {
    const id = stack.pop()!;
    for (const f of all) {
      if (f.parentId === id && !out.has(f.id)) {
        out.add(f.id);
        stack.push(f.id);
      }
    }
  }
  return out;
}

export function subtreeCounts(folders: FolderMap, drawings: DrawingMap, folderId: string) {
  const ids = descendantFolderIds(folders, folderId);
  ids.add(folderId);
  const drawingCount = Object.values(drawings).filter((d) => d.folderId && ids.has(d.folderId)).length;
  return { folderCount: ids.size - 1, drawingCount };
}

/** Whether a folder may be moved under `targetParentId` (null = root). */
export function canMoveFolder(folders: FolderMap, folderId: string, targetParentId: string | null): boolean {
  if (targetParentId === null) return folders[folderId]?.parentId !== null;
  if (targetParentId === folderId) return false;
  if (folders[folderId]?.parentId === targetParentId) return false;
  return !descendantFolderIds(folders, folderId).has(targetParentId);
}

/** Human readable "System Design / URL Shortener" location label. */
export function locationLabel(folders: FolderMap, folderId: string | null): string {
  const path = folderPath(folders, folderId);
  return path.length ? path.map((f) => f.name).join(" / ") : "Workspace";
}

export function uniqueName(base: string, existing: string[]): string {
  const taken = new Set(existing.map((n) => n.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) {
    const candidate = `${base} ${i}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

export interface SearchHit {
  kind: "folder" | "drawing";
  id: string;
  name: string;
  location: string;
  score: number;
}

/** Simple ranked substring / subsequence search over names. */
export function searchWorkspace(folders: FolderMap, drawings: DrawingMap, query: string): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const score = (name: string): number => {
    const n = name.toLowerCase();
    if (n === q) return 100;
    if (n.startsWith(q)) return 80;
    if (n.split(/\s+/).some((w) => w.startsWith(q))) return 60;
    if (n.includes(q)) return 40;
    let i = 0;
    for (const ch of n) if (ch === q[i]) i++;
    return i === q.length ? 10 : 0;
  };
  const hits: SearchHit[] = [];
  for (const f of Object.values(folders)) {
    const s = score(f.name);
    if (s) hits.push({ kind: "folder", id: f.id, name: f.name, location: locationLabel(folders, f.parentId), score: s });
  }
  for (const d of Object.values(drawings)) {
    const s = score(d.title);
    if (s) hits.push({ kind: "drawing", id: d.id, name: d.title, location: locationLabel(folders, d.folderId), score: s });
  }
  return hits.sort((a, b) => b.score - a.score || collator.compare(a.name, b.name));
}

/* ----------------------------------------------------------------------------
 * Sorting & folder summaries
 * ------------------------------------------------------------------------- */

export type SortKey = "name" | "updated" | "created";

const newestFirst = (a: string, b: string) => b.localeCompare(a);

export function sortFolders(list: FolderDTO[], key: SortKey, stats?: (id: string) => { lastModified: string }): FolderDTO[] {
  const out = [...list];
  if (key === "name") return out.sort(byName);
  if (key === "created") return out.sort((a, b) => newestFirst(a.createdAt, b.createdAt) || byName(a, b));
  return out.sort(
    (a, b) =>
      newestFirst(stats?.(a.id).lastModified ?? a.updatedAt, stats?.(b.id).lastModified ?? b.updatedAt) || byName(a, b),
  );
}

export function sortDrawings(list: DrawingMetaDTO[], key: SortKey): DrawingMetaDTO[] {
  const out = [...list];
  if (key === "name") return out.sort(byTitle);
  if (key === "created") return out.sort((a, b) => newestFirst(a.createdAt, b.createdAt) || byTitle(a, b));
  return out.sort((a, b) => newestFirst(a.updatedAt, b.updatedAt) || byTitle(a, b));
}

export interface FolderSummary {
  /** Folders directly inside. */
  folderCount: number;
  /** Drawings anywhere in the subtree. */
  drawingCount: number;
  /** Newest change of the folder itself or any drawing in its subtree. */
  lastModified: string;
  /** Up to three thumbnail URLs from the subtree, most recently edited first. */
  previews: string[];
}

export function folderSummary(folders: FolderMap, drawings: DrawingMap, folderId: string): FolderSummary {
  const folder = folders[folderId];
  const ids = descendantFolderIds(folders, folderId);
  ids.add(folderId);
  const inside = Object.values(drawings)
    .filter((d) => d.folderId && ids.has(d.folderId))
    .sort((a, b) => newestFirst(a.updatedAt, b.updatedAt));
  const folderTimes = [...ids].map((id) => folders[id]?.updatedAt ?? "");
  const lastModified = [folder?.updatedAt ?? "", inside[0]?.updatedAt ?? "", ...folderTimes].sort(newestFirst)[0] ?? "";
  return {
    folderCount: Object.values(folders).filter((f) => f.parentId === folderId).length,
    drawingCount: inside.length,
    lastModified,
    previews: inside.flatMap((d) => (d.thumbnailUrl ? [d.thumbnailUrl] : [])).slice(0, 3),
  };
}

/** Plural-aware "3 drawings · 2 folders". */
export function countLabel(drawingCount: number, folderCount = 0): string {
  const parts: string[] = [];
  parts.push(`${drawingCount} drawing${drawingCount === 1 ? "" : "s"}`);
  if (folderCount) parts.push(`${folderCount} folder${folderCount === 1 ? "" : "s"}`);
  return parts.join(" · ");
}
