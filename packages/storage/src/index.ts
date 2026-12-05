/**
 * @sketchdoc/storage — blob storage behind one interface (§5). Server-only.
 *   STORAGE_DRIVER=fs (default): local disk under STORAGE_DIR, signed URLs served by the web app.
 *   STORAGE_DRIVER=r2: Cloudflare R2 (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET).
 */
import { FileSystemBlobStore } from "./fs-store";
import { R2BlobStore } from "./r2-store";
import type { BlobStore } from "./types";

export type { BlobStore, BlobHead, SignedPut } from "./types";
export { DEFAULT_GET_EXPIRES_IN, DEFAULT_PUT_EXPIRES_IN } from "./types";
export { storageKeys, assertValidKey, KEY_RE } from "./keys";
export { signLocal, verifyLocal, type LocalSignature } from "./signing";
export { FileSystemBlobStore, LOCAL_ROUTE } from "./fs-store";
export { R2BlobStore, type R2Config } from "./r2-store";

const DEV_SIGNING_SECRET = "outpost-dev-storage-signing-secret";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (STORAGE_DRIVER=r2)`);
  return v;
}

/** Secret for the fs driver's local URLs. Required in production. */
export function localSigningSecret(): string {
  const v = process.env.STORAGE_SIGNING_SECRET;
  if (v) return v;
  if (process.env.NODE_ENV === "production" && process.env.SKETCHDOC_ALLOW_DEV_SECRETS !== "1") {
    throw new Error("STORAGE_SIGNING_SECRET is not set");
  }
  return DEV_SIGNING_SECRET;
}

export function createBlobStoreFromEnv(env: NodeJS.ProcessEnv = process.env): BlobStore {
  const driver = env.STORAGE_DRIVER ?? "fs";
  if (driver === "r2") {
    return new R2BlobStore({
      accountId: required("R2_ACCOUNT_ID"),
      accessKeyId: required("R2_ACCESS_KEY_ID"),
      secretAccessKey: required("R2_SECRET_ACCESS_KEY"),
      bucket: required("R2_BUCKET"),
      endpoint: env.R2_ENDPOINT || undefined,
    });
  }
  if (driver !== "fs") throw new Error(`Unknown STORAGE_DRIVER "${driver}" (expected fs or r2)`);
  return new FileSystemBlobStore(env.STORAGE_DIR ?? "./storage", localSigningSecret());
}

let store: BlobStore | null = null;

export function getBlobStore(): BlobStore {
  store ??= createBlobStoreFromEnv();
  return store;
}

/** Tests only: replace the process-wide store. */
export function setBlobStoreForTests(next: BlobStore | null): void {
  store = next;
}
