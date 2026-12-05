import { describe, expect, it } from "vitest";
import { db } from "@sketchdoc/db";
import * as drawings from "@/app/api/drawings/route";
import * as drawing from "@/app/api/drawings/[drawingId]/route";
import * as duplicate from "@/app/api/drawings/[drawingId]/duplicate/route";
import * as files from "@/app/api/drawings/[drawingId]/files/[fileId]/route";
import * as thumbnail from "@/app/api/drawings/[drawingId]/thumbnail/route";
import * as folders from "@/app/api/folders/route";
import * as cover from "@/app/api/folders/[folderId]/cover/route";
import * as uploads from "@/app/api/uploads/route";
import * as complete from "@/app/api/uploads/[assetId]/complete/route";
import * as local from "@/app/api/storage/local/[...key]/route";
import { call, jsonOf, newDevice, type Device } from "@/test/api";

const bytes = (n: number) => new Uint8Array(new ArrayBuffer(n)).map((_, i) => i % 251);

/** Sends a request to the fs driver's signed-URL route, as the browser would. */
async function hitLocal(url: string, init: { method: string; body?: Uint8Array<ArrayBuffer>; headers?: Record<string, string> }) {
  const u = new URL(url, "http://localhost:3600");
  const key = u.pathname.replace("/api/storage/local/", "").split("/");
  const req = new Request(u, { method: init.method, body: init.body, headers: init.headers });
  return (init.method === "PUT" ? local.PUT : local.GET)(req, { params: Promise.resolve({ key }) } as never);
}

async function newBoard(device: Device) {
  return (await jsonOf<{ id: string }>(await call(drawings.POST, { device, json: { title: "Board", folderId: null } }))).id;
}

async function upload(device: Device, body: Record<string, unknown>, data: Uint8Array<ArrayBuffer>) {
  const ticket = await jsonOf<{ assetId: string; url: string; headers: Record<string, string> }>(
    await call(uploads.POST, { device, json: body }),
  );
  const put = await hitLocal(ticket.url, { method: "PUT", body: data, headers: ticket.headers });
  return { ticket, put };
}

describe("signed uploads (fs driver)", () => {
  it("uploads a board file, then serves it through a signed redirect", async () => {
    const device = await newDevice();
    const boardId = await newBoard(device);
    const data = bytes(1000);
    const { ticket, put } = await upload(device, { purpose: "board-file", drawingId: boardId, fileId: "hash1", mime: "image/png", bytes: 1000 }, data);
    expect(put.status).toBe(200);
    expect(await db.asset.findUnique({ where: { id: ticket.assetId } })).toMatchObject({ status: "PENDING" });

    const done = await call(complete.POST, { device, params: { assetId: ticket.assetId } });
    expect(done.status).toBe(200);
    expect(await db.asset.findUnique({ where: { id: ticket.assetId } })).toMatchObject({ status: "READY", kind: "BOARD_FILE" });

    const board = await jsonOf<{ fileIds: string[] }>(await call(drawing.GET, { device, params: { drawingId: boardId } }));
    expect(board.fileIds).toEqual(["hash1"]);
    const redirect = await call(files.GET, { device, params: { drawingId: boardId, fileId: "hash1" } });
    expect(redirect.status).toBe(302);
    const got = await hitLocal(redirect.headers.get("location")!, { method: "GET" });
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(data);
  });

  it("rejects a size mismatch on complete, and a tampered or mismatched PUT", async () => {
    const device = await newDevice();
    const boardId = await newBoard(device);
    const ticket = await jsonOf<{ assetId: string; url: string; headers: Record<string, string> }>(
      await call(uploads.POST, { device, json: { purpose: "board-file", drawingId: boardId, fileId: "h2", mime: "image/png", bytes: 10 } }),
    );
    expect((await hitLocal(ticket.url, { method: "PUT", body: bytes(11), headers: ticket.headers })).status).toBe(400);
    expect((await hitLocal(ticket.url, { method: "PUT", body: bytes(10), headers: { "Content-Type": "image/svg+xml" } })).status).toBe(403);
    expect((await hitLocal(ticket.url.replace(/sig=[^&]+/, "sig=forged"), { method: "PUT", body: bytes(10), headers: ticket.headers })).status).toBe(403);
    expect((await call(complete.POST, { device, params: { assetId: ticket.assetId } })).status).toBe(400);

    // Bytes on disk that differ from the declared size are refused at complete.
    const store = (await import("@sketchdoc/storage")).getBlobStore();
    const asset = await db.asset.findUniqueOrThrow({ where: { id: ticket.assetId } });
    await store.put(asset.storageKey, bytes(9));
    expect((await call(complete.POST, { device, params: { assetId: ticket.assetId } })).status).toBe(400);
  });

  it.each([
    [{ purpose: "board-file", mime: "image/png", bytes: 10, fileId: "x" }, "no board"],
    [{ purpose: "board-file", mime: "application/pdf", bytes: 10, fileId: "x", drawingId: "b" }, "a type not allowed"],
    [{ purpose: "thumbnail", mime: "image/png", bytes: 3 * 1024 * 1024, drawingId: "b" }, "too big"],
  ] as [Record<string, unknown>, string][])("refuses %j (%s)", async (body) => {
    const device = await newDevice();
    expect((await call(uploads.POST, { device, json: body })).status).toBe(400);
  });

  it("only lets owners and editors upload", async () => {
    const owner = await newDevice();
    const other = await newDevice();
    const boardId = await newBoard(owner);
    const res = await call(uploads.POST, { device: other, json: { purpose: "thumbnail", drawingId: boardId, mime: "image/png", bytes: 10 } });
    expect(res.status).toBe(404);
  });

  it("uploads a thumbnail and a folder cover, replacing the previous ones", async () => {
    const device = await newDevice();
    const boardId = await newBoard(device);
    for (const n of [10, 20]) {
      const { ticket } = await upload(device, { purpose: "thumbnail", drawingId: boardId, mime: "image/png", bytes: n }, bytes(n));
      const done = await jsonOf<{ drawing: { thumbnailUrl: string } }>(await call(complete.POST, { device, params: { assetId: ticket.assetId } }));
      expect(done.drawing.thumbnailUrl).toBe(`/api/drawings/${boardId}/thumbnail?v=${ticket.assetId}`);
    }
    expect(await db.asset.count({ where: { drawingId: boardId, kind: "THUMBNAIL" } })).toBe(1);
    expect((await call(thumbnail.GET, { device, params: { drawingId: boardId } })).status).toBe(302);

    const folder = await jsonOf<{ id: string }>(await call(folders.POST, { device, json: { name: "Biology" } }));
    const { ticket } = await upload(device, { purpose: "cover", folderId: folder.id, mime: "image/webp", bytes: 30 }, bytes(30));
    const done = await jsonOf<{ folder: { coverUrl: string } }>(await call(complete.POST, { device, params: { assetId: ticket.assetId } }));
    expect(done.folder.coverUrl).toContain(`/api/folders/${folder.id}/cover?v=`);
    const redirect = await call(cover.GET, { device, params: { folderId: folder.id } });
    expect(redirect.status).toBe(302);
    expect((await hitLocal(redirect.headers.get("location")!, { method: "GET" })).headers.get("content-type")).toBe("image/webp");
  });

  it("duplicates a board with copies of its files and thumbnail", async () => {
    const device = await newDevice();
    const boardId = await newBoard(device);
    await call(files.PUT, { device, method: "PUT", params: { drawingId: boardId, fileId: "f1" }, body: bytes(5), headers: { "content-type": "image/png" } });
    await call(thumbnail.PUT, { device, method: "PUT", params: { drawingId: boardId }, body: bytes(6), headers: { "content-type": "image/png" } });
    const copy = await jsonOf<{ id: string; thumbnailUrl: string }>(await call(duplicate.POST, { device, params: { drawingId: boardId } }));
    expect(copy.thumbnailUrl).toBeTruthy();
    const copied = await call(files.GET, { device, params: { drawingId: copy.id, fileId: "f1" } });
    const got = await hitLocal(copied.headers.get("location")!, { method: "GET" });
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(bytes(5));

    // Deleting the original keeps the copy's blobs.
    await call(drawing.DELETE, { device, method: "DELETE", params: { drawingId: boardId } });
    const again = await call(files.GET, { device, params: { drawingId: copy.id, fileId: "f1" } });
    expect((await hitLocal(again.headers.get("location")!, { method: "GET" })).status).toBe(200);
  });
});
