import { expect, type APIRequestContext, type Page } from "@playwright/test";
import type { DrawingDTO, DrawingMetaDTO, FolderDTO } from "../src/lib/contracts";

let counter = 0;
/** Unique, readable names so tests never collide. */
export const uniq = (base: string) => `${base} ${Date.now().toString(36)}${(counter++).toString(36)}`;

export async function apiCreateFolder(request: APIRequestContext, name: string, parentId: string | null = null) {
  const res = await request.post("/api/folders", { data: { name, parentId } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as FolderDTO;
}

export async function apiCreateDrawing(request: APIRequestContext, title: string, folderId: string | null = null) {
  const res = await request.post("/api/drawings", { data: { title, folderId } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as DrawingMetaDTO;
}

export async function apiGetDrawing(request: APIRequestContext, id: string) {
  const res = await request.get(`/api/drawings/${id}`);
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as DrawingDTO;
}

/** Waits for the Excalidraw canvas to be interactive. */
export async function waitForEditor(page: Page) {
  await page.locator(".excalidraw .App-toolbar").waitFor({ timeout: 30_000 });
  await expect(page.getByRole("status")).toHaveText(/Saved/);
}

/** Draws a rectangle with the native Excalidraw tool. */
export async function drawRectangle(page: Page, x: number, y: number, w = 160, h = 100) {
  // The radio input is visually covered by its icon; force the click.
  await page.locator('[data-testid="toolbar-rectangle"]').click({ force: true });
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + w, y + h, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
}

/** Resolves once the next scene save request completes successfully. */
export function nextSave(page: Page) {
  return page.waitForResponse(
    (r) => r.url().includes("/scene") && r.request().method() === "PUT" && r.status() === 200,
    { timeout: 15_000 },
  );
}
