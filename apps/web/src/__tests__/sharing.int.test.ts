import { beforeAll, describe, expect, it } from "vitest";
import { jwtVerify } from "jose";
import * as drawings from "@/app/api/drawings/route";
import * as drawing from "@/app/api/drawings/[drawingId]/route";
import * as scene from "@/app/api/drawings/[drawingId]/scene/route";
import * as share from "@/app/api/drawings/[drawingId]/share/route";
import * as join from "@/app/api/drawings/[drawingId]/join/route";
import * as open from "@/app/api/drawings/[drawingId]/open/route";
import * as trash from "@/app/api/drawings/[drawingId]/trash/route";
import * as comments from "@/app/api/drawings/[drawingId]/comments/route";
import * as files from "@/app/api/drawings/[drawingId]/files/[fileId]/route";
import * as workspace from "@/app/api/workspace/route";
import * as rtToken from "@/app/api/realtime/token/route";
import { call, jsonOf, newDevice, type Device } from "@/test/api";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
const sceneWith = (text: string) => ({ elements: [{ id: "t1", type: "text", text }], appState: {} });

let owner: Device;
let guest: Device;
let stranger: Device;
let boardId: string;
let token: string;

async function setShare(body: Record<string, unknown>) {
  const res = await call(share.PATCH, { device: owner, method: "PATCH", params: { drawingId: boardId }, json: body });
  expect(res.status).toBe(200);
  return jsonOf<{ shareToken: string | null; shareRole: string }>(res);
}

beforeAll(async () => {
  [owner, guest, stranger] = await Promise.all([newDevice(), newDevice(), newDevice()]);
  const created = await jsonOf<{ id: string }>(
    await call(drawings.POST, { device: owner, json: { title: "Krebs cycle", folderId: null, sceneData: sceneWith("Citrate") } }),
  );
  boardId = created.id;
  const put = await call(files.PUT, {
    device: owner, method: "PUT", params: { drawingId: boardId, fileId: "img1" }, body: PNG, headers: { "content-type": "image/png" },
  });
  expect(put.status).toBe(204);
  token = (await setShare({ visibility: "SHARED" })).shareToken!;
});

describe("share grants", () => {
  it("hides a private board from other devices", async () => {
    const privateBoard = await jsonOf<{ id: string }>(await call(drawings.POST, { device: owner, json: { title: "Private", folderId: null } }));
    expect((await call(drawing.GET, { device: guest, params: { drawingId: privateBoard.id } })).status).toBe(404);
  });

  it("refuses a wrong token and needs a join before reading", async () => {
    expect((await call(drawing.GET, { device: guest, params: { drawingId: boardId } })).status).toBe(404);
    expect((await call(join.POST, { device: guest, params: { drawingId: boardId }, json: { shareToken: "wrong" } })).status).toBe(403);
  });

  it("lets a joined device read the board, its files and save as an editor", async () => {
    const joined = await call(join.POST, { device: guest, params: { drawingId: boardId }, json: { shareToken: token } });
    expect(await jsonOf(joined)).toMatchObject({ id: boardId, role: "EDITOR", folderId: null });

    const board = await jsonOf<{ role: string; sceneData: unknown; fileIds: string[]; version: number }>(
      await call(drawing.GET, { device: guest, params: { drawingId: boardId } }),
    );
    expect(board).toMatchObject({ role: "EDITOR", sceneData: sceneWith("Citrate"), fileIds: ["img1"] });

    const file = await call(files.GET, { device: guest, params: { drawingId: boardId, fileId: "img1" } });
    expect(file.status).toBe(302);
    expect(file.headers.get("location")).toMatch(/^\/api\/storage\/local\/drawings\/.+\/files\/img1\?/);

    const saved = await call(scene.PUT, {
      device: guest, method: "PUT", params: { drawingId: boardId }, json: { baseVersion: board.version, sceneData: sceneWith("Isocitrate") },
    });
    expect(saved.status).toBe(200);
    const stale = await call(scene.PUT, {
      device: owner, method: "PUT", params: { drawingId: boardId }, json: { baseVersion: board.version, sceneData: sceneWith("x") },
    });
    expect(stale.status).toBe(409);

    expect((await call(open.POST, { device: guest, params: { drawingId: boardId } })).status).toBe(200);
    const ws = await jsonOf<{ sharedWithMe: { id: string; role: string }[]; drawings: unknown[] }>(await call(workspace.GET, { device: guest }));
    expect(ws.sharedWithMe).toEqual([expect.objectContaining({ id: boardId, role: "EDITOR" })]);
    expect(ws.drawings).toEqual([]);
  });

  it("keeps owner-only actions for the owner", async () => {
    expect((await call(drawing.PATCH, { device: guest, method: "PATCH", params: { drawingId: boardId }, json: { title: "Mine" } })).status).toBe(404);
    expect((await call(drawing.DELETE, { device: guest, method: "DELETE", params: { drawingId: boardId } })).status).toBe(404);
    expect((await call(share.GET, { device: guest, params: { drawingId: boardId } })).status).toBe(404);
  });

  it("mints realtime tokens for the owner and grant holders only", async () => {
    const res = await call(rtToken.POST, { device: guest, json: { boardId } });
    const body = await jsonOf<{ token: string; documentName: string; role: string }>(res);
    expect(body).toMatchObject({ documentName: `board:${boardId}`, role: "EDITOR" });
    const { payload } = await jwtVerify(body.token, new TextEncoder().encode("int-test-realtime-secret"), { audience: "outpost-realtime" });
    expect(payload).toMatchObject({ sub: guest.userId, bid: boardId, role: "EDITOR" });
    expect((await call(rtToken.POST, { device: stranger, json: { boardId } })).status).toBe(404);
    // Passing the share token joins first.
    expect((await call(rtToken.POST, { device: stranger, json: { boardId, shareToken: token } })).status).toBe(200);
  });

  it("applies the link role: viewers read, commenters comment, neither saves", async () => {
    await setShare({ visibility: "SHARED", shareRole: "VIEWER" });
    const board = await jsonOf<{ role: string; version: number }>(await call(drawing.GET, { device: guest, params: { drawingId: boardId } }));
    expect(board.role).toBe("VIEWER");
    const save = await call(scene.PUT, { device: guest, method: "PUT", params: { drawingId: boardId }, json: { baseVersion: board.version, sceneData: sceneWith("v") } });
    expect(save.status).toBe(403);
    const comment = { authorName: "Guest", body: "Nice", x: 1, y: 2 };
    expect((await call(comments.POST, { device: guest, params: { drawingId: boardId }, json: comment })).status).toBe(403);
    expect((await call(files.PUT, { device: guest, method: "PUT", params: { drawingId: boardId, fileId: "img2" }, body: PNG, headers: { "content-type": "image/png" } })).status).toBe(403);

    await setShare({ visibility: "SHARED", shareRole: "COMMENTER" });
    expect((await call(comments.POST, { device: guest, params: { drawingId: boardId }, json: comment })).status).toBe(201);
    expect(await jsonOf<unknown[]>(await call(comments.GET, { device: guest, params: { drawingId: boardId } }))).toHaveLength(1);
    await setShare({ visibility: "SHARED", shareRole: "EDITOR" });
  });

  it("revokes grants when the link is rotated or the board goes private", async () => {
    const rotated = await setShare({ visibility: "SHARED", rotateToken: true });
    expect(rotated.shareToken).not.toBe(token);
    expect((await call(drawing.GET, { device: guest, params: { drawingId: boardId } })).status).toBe(404);
    expect((await call(join.POST, { device: guest, params: { drawingId: boardId }, json: { shareToken: token } })).status).toBe(403);

    token = rotated.shareToken!;
    expect((await call(join.POST, { device: guest, params: { drawingId: boardId }, json: { shareToken: token } })).status).toBe(200);
    await setShare({ visibility: "PRIVATE" });
    expect((await call(drawing.GET, { device: guest, params: { drawingId: boardId } })).status).toBe(404);
    expect((await jsonOf<{ sharedWithMe: unknown[] }>(await call(workspace.GET, { device: guest }))).sharedWithMe).toEqual([]);
  });

  it("hides trashed boards from grant holders", async () => {
    token = (await setShare({ visibility: "SHARED" })).shareToken!;
    await call(join.POST, { device: guest, params: { drawingId: boardId }, json: { shareToken: token } });
    expect((await call(trash.POST, { device: owner, params: { drawingId: boardId } })).status).toBeLessThan(300);
    expect((await call(drawing.GET, { device: guest, params: { drawingId: boardId } })).status).toBe(404);
    expect((await call(drawing.GET, { device: owner, params: { drawingId: boardId } })).status).toBe(200);
  });
});
