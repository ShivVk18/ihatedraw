import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FileSystemBlobStore, R2BlobStore, storageKeys, verifyLocal } from "../index";

describe("FileSystemBlobStore", () => {
  let dir: string;
  let store: FileSystemBlobStore;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "sketchdoc-storage-"));
    store = new FileSystemBlobStore(dir, "secret");
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("puts, heads, copies, gets and deletes", async () => {
    const key = storageKeys.boardFile("d1", "f1");
    await store.put(key, new Uint8Array([1, 2, 3]));
    expect(await store.head(key)).toEqual({ bytes: 3, contentType: null });
    await store.copy(key, storageKeys.boardFile("d2", "f1"));
    expect([...(await store.get(storageKeys.boardFile("d2", "f1")))!]).toEqual([1, 2, 3]);
    await store.deletePrefix(storageKeys.boardPrefix("d1"));
    expect(await store.get(key)).toBeNull();
    expect(await store.head(key)).toBeNull();
  });

  it("rejects keys that escape the root", async () => {
    await expect(store.put("../x", new Uint8Array([1]))).rejects.toThrow(/Invalid blob key/);
    await expect(store.signGet("a/../../b")).rejects.toThrow(/Invalid blob key/);
  });

  it("signs PUT URLs over method, key, expiry, type and length", async () => {
    const key = storageKeys.thumbnail("d1", "abc");
    const put = await store.signPut(key, { contentType: "image/png", contentLength: 42 });
    expect(put.method).toBe("PUT");
    expect(put.headers).toEqual({ "Content-Type": "image/png" });
    const url = new URL(put.url, "http://x");
    expect(url.pathname).toBe(`/api/storage/local/${key}`);
    const exp = Number(url.searchParams.get("exp"));
    const sig = url.searchParams.get("sig")!;
    const base = { method: "PUT" as const, key, exp, contentType: "image/png" };
    expect(verifyLocal({ ...base, contentLength: 42 }, sig, "secret")).toBe(true);
    expect(verifyLocal({ ...base, contentLength: 43 }, sig, "secret")).toBe(false);
    expect(verifyLocal({ ...base, contentType: "image/svg+xml", contentLength: 42 }, sig, "secret")).toBe(false);
    expect(verifyLocal({ ...base, contentLength: 42 }, sig, "other")).toBe(false);
    expect(verifyLocal({ ...base, contentLength: 42 }, sig, "secret", (exp + 1) * 1000)).toBe(false);
  });
});

describe("R2BlobStore presigning (offline)", () => {
  const store = new R2BlobStore({ accountId: "acc", accessKeyId: "AKID", secretAccessKey: "SECRET", bucket: "sketchdoc-test" });

  it("presigns a PUT that binds content type and length", async () => {
    const put = await store.signPut("drawings/d1/files/f1", { contentType: "image/png", contentLength: 10, expiresIn: 60 });
    const url = new URL(put.url);
    expect(url.host).toBe("sketchdoc-test.acc.r2.cloudflarestorage.com");
    expect(url.pathname).toBe("/drawings/d1/files/f1");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("60");
    const signed = url.searchParams.get("X-Amz-SignedHeaders")!.split(";");
    expect(signed).toEqual(expect.arrayContaining(["content-length", "content-type", "host"]));
  });

  it("presigns a GET", async () => {
    const get = new URL(await store.signGet("drawings/d1/thumb-x.png", { contentType: "image/png" }));
    expect(get.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(get.searchParams.get("response-content-type")).toBe("image/png");
  });
});
