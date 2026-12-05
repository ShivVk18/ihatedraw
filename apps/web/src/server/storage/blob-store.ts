import "server-only";
import { mkdir, readFile, rm, writeFile, copyFile, rename } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";

/**
 * Storage for binary assets (embedded images, thumbnails). Postgres only keeps
 * keys pointing here, never the bytes themselves.
 */
export interface BlobStore {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  copy(fromKey: string, toKey: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Removes every blob under `prefix/`. */
  deletePrefix(prefix: string): Promise<void>;
}

const KEY_RE = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_.-]+)*$/;

export class FileSystemBlobStore implements BlobStore {
  private readonly root: string;

  constructor(rootDir: string) {
    this.root = resolve(rootDir);
  }

  private pathFor(key: string): string {
    if (!KEY_RE.test(key) || key.includes("..")) throw new Error(`Invalid blob key: ${key}`);
    const full = resolve(this.root, key);
    if (!full.startsWith(this.root + sep)) throw new Error(`Blob key escapes root: ${key}`);
    return full;
  }

  async put(key: string, data: Uint8Array): Promise<void> {
    const target = this.pathFor(key);
    await mkdir(dirname(target), { recursive: true });
    // Write-then-rename so readers never observe a partially written file.
    const tmp = `${target}.${randomUUID()}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, target);
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.pathFor(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  async copy(fromKey: string, toKey: string): Promise<void> {
    const target = this.pathFor(toKey);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(this.pathFor(fromKey), target);
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }

  async deletePrefix(prefix: string): Promise<void> {
    await rm(this.pathFor(prefix), { recursive: true, force: true });
  }
}

let store: BlobStore | null = null;

export function getBlobStore(): BlobStore {
  store ??= new FileSystemBlobStore(process.env.STORAGE_DIR ?? "./storage");
  return store;
}

/** Blob key layout — all of a drawing's blobs live under `drawings/<id>/`. */
export const blobKeys = {
  drawingPrefix: (drawingId: string) => `drawings/${drawingId}`,
  file: (drawingId: string, fileId: string) => `drawings/${drawingId}/files/${fileId}`,
  thumbnail: (drawingId: string, stamp: string) => `drawings/${drawingId}/thumb-${stamp}.png`,
  folderPrefix: (folderId: string) => `folders/${folderId}`,
  cover: (folderId: string, stamp: string) => `folders/${folderId}/cover-${stamp}`,
};
