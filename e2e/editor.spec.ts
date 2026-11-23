import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import {
  apiCreateDrawing,
  apiCreateFolder,
  apiGetDrawing,
  drawRectangle,
  nextSave,
  uniq,
  waitForEditor,
} from "./helpers";

test.describe("drawing editor", () => {
  test("creates a drawing, autosaves, and reopens it exactly after a refresh", async ({ page, request }) => {
    const folder = await apiCreateFolder(request, uniq("Canvas"));
    await page.goto(`/folders/${folder.id}`);
    await page.getByRole("main").getByRole("button", { name: "New drawing", exact: true }).click();
    await expect(page).toHaveURL(/\/d\//);
    const id = page.url().split("/d/")[1];
    await waitForEditor(page);

    // Opening alone must not write anything.
    expect((await apiGetDrawing(request, id)).version).toBe(1);

    const saved = nextSave(page);
    await drawRectangle(page, 500, 300);
    await saved;
    await expect(page.getByRole("status")).toHaveText(/Saved/);

    const stored = await apiGetDrawing(request, id);
    expect(stored.sceneData.elements).toHaveLength(1);
    expect(stored.sceneData.elements[0].type).toBe("rectangle");

    await page.reload();
    await waitForEditor(page);
    // Excalidraw restores the element: selecting all should select exactly one.
    await page.locator(".excalidraw").click({ position: { x: 1000, y: 700 } });
    await page.keyboard.press("ControlOrMeta+a");
    await expect(page.locator(".excalidraw .App-menu__left")).toBeVisible(); // properties panel = selection exists
    expect((await apiGetDrawing(request, id)).sceneData.elements).toHaveLength(1);

    // Leaving the editor produces a thumbnail for the card.
    await page.getByRole("link", { name: "Back to workspace" }).click();
    await expect(page.getByRole("heading", { name: folder.name })).toBeVisible();
    await expect.poll(async () => (await apiGetDrawing(request, id)).thumbnailUrl, { timeout: 10_000 }).not.toBeNull();
  });

  test("never lets a stale tab overwrite newer content (conflict dialog)", async ({ browser, request }) => {
    const d = await apiCreateDrawing(request, uniq("Shared"));
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const tabA = await ctx.newPage();
    const tabB = await ctx.newPage();
    await tabA.goto(`/d/${d.id}`);
    await tabB.goto(`/d/${d.id}`);
    await waitForEditor(tabA);
    await waitForEditor(tabB);

    const savedA = nextSave(tabA);
    await drawRectangle(tabA, 400, 300);
    await savedA;

    // Tab B is still based on version 1: its save must be rejected.
    const conflict = tabB.waitForResponse((r) => r.url().includes("/scene") && r.status() === 409);
    await drawRectangle(tabB, 700, 400);
    await conflict;
    const dialog = tabB.getByRole("alertdialog");
    await expect(dialog).toContainText("changed somewhere else");
    expect((await apiGetDrawing(request, d.id)).sceneData.elements).toHaveLength(1);

    // Explicitly keeping B's version overwrites.
    const forced = nextSave(tabB);
    await dialog.getByRole("button", { name: "Keep mine (overwrite)" }).click();
    await forced;
    await expect(tabB.getByRole("status")).toHaveText(/Saved/);
    expect((await apiGetDrawing(request, d.id)).version).toBe(3);
    await ctx.close();
  });

  test("exports .excalidraw / PNG / SVG and re-imports the file as a new drawing", async ({ page, request }) => {
    const d = await apiCreateDrawing(request, uniq("Exportable"));
    await page.goto(`/d/${d.id}`);
    await waitForEditor(page);
    const saved = nextSave(page);
    await drawRectangle(page, 450, 300);
    await drawRectangle(page, 700, 450, 120, 80);
    await saved;

    const download = async (item: RegExp) => {
      await page.getByRole("button", { name: "Export", exact: true }).click();
      const pending = page.waitForEvent("download");
      await page.getByRole("menuitem", { name: item }).click();
      return pending;
    };

    const json = await download(/Excalidraw file/);
    expect(json.suggestedFilename()).toBe(`${d.title}.excalidraw`);
    const jsonPath = await json.path();
    const parsed = JSON.parse(await readFile(jsonPath, "utf8")) as { type: string; elements: unknown[] };
    expect(parsed.type).toBe("excalidraw");
    expect(parsed.elements).toHaveLength(2);

    const png = await download(/PNG/);
    expect(png.suggestedFilename()).toMatch(/\.png$/);
    expect((await readFile(await png.path())).subarray(1, 4).toString()).toBe("PNG");

    const svg = await download(/SVG/);
    expect((await readFile(await svg.path(), "utf8")).includes("<svg")).toBe(true);

    // Import into a folder.
    const folder = await apiCreateFolder(request, uniq("Imports"));
    await page.goto(`/folders/${folder.id}`);
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("main").getByRole("button", { name: "Import", exact: true }).click();
    await (await chooser).setFiles({ name: "imported-diagram.excalidraw", mimeType: "application/json", buffer: await readFile(jsonPath) });
    await expect(page).toHaveURL(/\/d\//);
    await waitForEditor(page);
    await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText("imported-diagram");
    const importedId = page.url().split("/d/")[1];
    const imported = await apiGetDrawing(request, importedId);
    expect(imported.folderId).toBe(folder.id);
    expect(imported.sceneData.elements).toHaveLength(2);
  });

  test("stores dropped images outside Postgres and restores them on reopen", async ({ page, request }) => {
    const d = await apiCreateDrawing(request, uniq("With image"));
    await page.goto(`/d/${d.id}`);
    await waitForEditor(page);

    const uploaded = page.waitForResponse(
      (r) => r.url().includes(`/api/drawings/${d.id}/files/`) && r.request().method() === "PUT" && r.status() === 204,
    );
    const saved = nextSave(page);
    // Drop a generated PNG onto the canvas, exactly like dragging a file in.
    const dataTransfer = await page.evaluateHandle(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 48;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#e8590c";
      ctx.fillRect(0, 0, 64, 48);
      const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), "image/png"));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], "orange.png", { type: "image/png" }));
      return dt;
    });
    await page.locator(".excalidraw canvas.interactive").dispatchEvent("drop", { dataTransfer, clientX: 600, clientY: 400 });
    await uploaded;
    await saved;

    const stored = await apiGetDrawing(request, d.id);
    expect(stored.fileIds).toHaveLength(1);
    const image = stored.sceneData.elements.find((el) => el.type === "image") as { fileId?: string } | undefined;
    expect(image?.fileId).toBe(stored.fileIds[0]);
    // The scene JSON holds a reference only, never the image bytes.
    expect(JSON.stringify(stored.sceneData)).not.toContain("data:image");

    const fileRes = await request.get(`/api/drawings/${d.id}/files/${stored.fileIds[0]}`);
    expect(fileRes.headers()["content-type"]).toBe("image/png");

    // Reopen: the file is fetched back and handed to Excalidraw.
    await page.reload();
    const refetched = page.waitForResponse((r) => r.url().includes(`/files/${stored.fileIds[0]}`) && r.status() === 200);
    await waitForEditor(page);
    await refetched;
  });

  test("rejects an invalid import with a clear error", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "New", exact: true }).first().click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("menuitem", { name: /Import/ }).click();
    await (await chooser).setFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from('{"hello":1}') });
    await expect(page.getByText(/Could not import notes\.json/)).toBeVisible();
  });

  test("shows a not-found state for a missing drawing", async ({ page }) => {
    await page.goto("/d/does-not-exist");
    await expect(page.getByText("Drawing not found")).toBeVisible();
  });
});
