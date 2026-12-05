/** A signed request the browser makes directly against the blob store. */
export interface SignedPut {
  url: string;
  method: "PUT";
  /** Headers the client must send unchanged (they are part of the signature). */
  headers: Record<string, string>;
  expiresAt: string;
}

export interface BlobHead {
  bytes: number;
  contentType: string | null;
}

/**
 * Storage for binary assets (canvas images, thumbnails, covers). Postgres only
 * keeps keys pointing here, never the bytes. Server-only: it holds credentials.
 */
export interface BlobStore {
  readonly driver: "fs" | "r2";
  put(key: string, data: Uint8Array, opts?: { contentType?: string }): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  head(key: string): Promise<BlobHead | null>;
  copy(fromKey: string, toKey: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Removes every blob under `prefix/`. */
  deletePrefix(prefix: string): Promise<void>;
  /** A URL the browser can PUT the bytes to. Content-Type and Content-Length are signed. */
  signPut(key: string, opts: { contentType: string; contentLength: number; expiresIn?: number }): Promise<SignedPut>;
  /** A short-lived URL to read the blob. Relative for the fs driver, absolute for R2. */
  signGet(key: string, opts?: { expiresIn?: number; contentType?: string; download?: string }): Promise<string>;
}

export const DEFAULT_PUT_EXPIRES_IN = 300;
export const DEFAULT_GET_EXPIRES_IN = 300;
