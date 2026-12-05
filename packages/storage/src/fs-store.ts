import { mkdir, readFile, rm, stat, writeFile, copyFile, rename } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { assertValidKey } from "./keys";
import { signLocal } from "./signing";
import {
  DEFAULT_GET_EXPIRES_IN,
  DEFAULT_PUT_EXPIRES_IN,
  type BlobHead,
  type BlobStore,
  type SignedPut,
} from "./types";

/** Route that serves signed local URLs (apps/web `/api/storage/local/[...key]`). */
export const LOCAL_ROUTE = "/api/storage/local";

/**
 * Local-disk driver for development and tests. Signed URLs point at the web
 * app's local storage route, which checks the HMAC and reads/writes this store.
 */
export class FileSystemBlobStore implements BlobStore {
  readonly driver = "fs" as const;
  private readonly root: string;

  constructor(
    rootDir: string,
    private readonly signingSecret: string,
  ) {
    this.root = resolve(rootDir);
  }

  private pathFor(key: string): string {
    assertValidKey(key);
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

  async head(key: string): Promise<BlobHead | null> {
    try {
      const s = await stat(this.pathFor(key));
      return { bytes: s.size, contentType: null };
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

  async signPut(
    key: string,
    opts: { contentType: string; contentLength: number; expiresIn?: number },
  ): Promise<SignedPut> {
    assertValidKey(key);
    const exp = Math.floor(Date.now() / 1000) + (opts.expiresIn ?? DEFAULT_PUT_EXPIRES_IN);
    const sig = signLocal(
      { method: "PUT", key, exp, contentType: opts.contentType, contentLength: opts.contentLength },
      this.signingSecret,
    );
    const qs = new URLSearchParams({ exp: String(exp), len: String(opts.contentLength), sig });
    return {
      url: `${LOCAL_ROUTE}/${key}?${qs}`,
      method: "PUT",
      headers: { "Content-Type": opts.contentType },
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  async signGet(key: string, opts?: { expiresIn?: number; contentType?: string }): Promise<string> {
    assertValidKey(key);
    const exp = Math.floor(Date.now() / 1000) + (opts?.expiresIn ?? DEFAULT_GET_EXPIRES_IN);
    const sig = signLocal({ method: "GET", key, exp, contentType: opts?.contentType }, this.signingSecret);
    const qs = new URLSearchParams({ exp: String(exp), sig });
    if (opts?.contentType) qs.set("ct", opts.contentType);
    return `${LOCAL_ROUTE}/${key}?${qs}`;
  }
}
