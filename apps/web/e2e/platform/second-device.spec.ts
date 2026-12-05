/**
 * Wave 1 done-when (§10): a board shared by link opens on a second device with
 * the same content and images. Two browser contexts = two devices (two cookies).
 *
 * Device B calls POST /api/drawings/:id/join itself, as B's editor will on
 * `?invite=` (requested from Agent B); everything after that is the real app.
 */
import { expect, test, type APIRequestContext } from "@playwright/test";

// A 2×2 red PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR4nGP4z8DwHwyBNAMDAE/DB/0P1y4uAAAAAElFTkSuQmCC",
  "base64",
);
const FILE_ID = "e2e_image_0001";

const base = { angle: 0, strokeColor: "#16181D", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 1,
  strokeStyle: "solid", roundness: null, roughness: 0, opacity: 100, seed: 1, version: 1, versionNonce: 1, isDeleted: false,
  groupIds: [], frameId: null, boundElements: null, updated: 1, locked: false };
const elements = [
  { ...base, id: "e2e_text", type: "text", x: 40, y: 40, width: 220, height: 30, text: "Citric acid cycle",
    originalText: "Citric acid cycle", fontSize: 24, fontFamily: 2, textAlign: "left", verticalAlign: "top", containerId: null, lineHeight: 1.25 },
  { ...base, id: "e2e_image", type: "image", x: 40, y: 120, width: 160, height: 160, fileId: FILE_ID, status: "saved", scale: [1, 1] },
];

async function ok<T>(res: Awaited<ReturnType<APIRequestContext["get"]>>): Promise<T> {
  expect(res.status(), await res.text()).toBeLessThan(300);
  return (await res.json()) as T;
}

test("a board shared by link opens on a second device with the same content and images", async ({ browser }) => {
  // Device A: create a board with text and an uploaded image (signed upload), then share it.
  const a = await browser.newContext();
  const pageA = await a.newPage();
  await pageA.goto("/");
  const board = await ok<{ id: string }>(
    await pageA.request.post("/api/drawings", { data: { title: "Krebs cycle (e2e)", folderId: null, sceneData: { elements, appState: {} } } }),
  );
  const ticket = await ok<{ assetId: string; url: string; headers: Record<string, string> }>(
    await pageA.request.post("/api/uploads", {
      data: { purpose: "board-file", drawingId: board.id, fileId: FILE_ID, mime: "image/png", bytes: PNG.byteLength },
    }),
  );
  const put = await pageA.request.put(ticket.url, { data: PNG, headers: ticket.headers });
  expect(put.status()).toBe(200);
  await ok(await pageA.request.post(`/api/uploads/${ticket.assetId}/complete`));
  const share = await ok<{ shareToken: string }>(
    await pageA.request.patch(`/api/drawings/${board.id}/share`, { data: { visibility: "SHARED" } }),
  );

  // The owner sees it too (sanity check of the editor itself).
  await pageA.goto(`/d/${board.id}`);
  await expect(pageA.getByText("Citric acid cycle").first()).toBeVisible({ timeout: 30_000 });

  // Device B: a separate browser context, so a different device cookie.
  const b = await browser.newContext();
  const pageB = await b.newPage();
  await pageB.goto("/");
  const blocked = await pageB.request.get(`/api/drawings/${board.id}`);
  expect(blocked.status()).toBe(404);

  const joined = await ok<{ role: string }>(
    await pageB.request.post(`/api/drawings/${board.id}/join`, { data: { shareToken: share.shareToken } }),
  );
  expect(joined.role).toBe("EDITOR");

  const imageResponse = pageB.waitForResponse(
    (r) => r.url().includes("/api/storage/local/") && r.url().includes(FILE_ID) && r.status() === 200,
  );
  await pageB.goto(`/d/${board.id}?invite=${encodeURIComponent(share.shareToken)}`);
  await expect(pageB.getByText("Citric acid cycle").first()).toBeVisible({ timeout: 30_000 });
  const img = await imageResponse;
  expect(img.headers()["content-type"]).toBe("image/png");
  expect(Buffer.from(await img.body()).equals(PNG)).toBe(true);
  await expect(pageB.locator('svg image[href^="data:image/png"]').first()).toBeAttached({ timeout: 15_000 });

  await a.close();
  await b.close();
});
