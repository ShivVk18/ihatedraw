import { expect, test } from "./fixtures";

/** Owner and a device that joined by invite edit the same board live (board:<id> room, async token). */
test("an invited device sees the owner's new box without reloading", async ({ page, browser }, info) => {
  test.skip(info.project.name === "mobile", "one live-sync check is enough");
  const created = await page.request.post("/api/drawings", { data: { title: "Live", folderId: null } });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()) as { id: string };
  const share = await page.request.patch(`/api/drawings/${id}/share`, { data: { visibility: "SHARED" } });
  const { shareToken } = (await share.json()) as { shareToken: string };

  const tokenOk = page.waitForResponse((r) => r.url().endsWith("/api/realtime/token") && r.ok());
  await page.goto(`/d/${id}`);
  await tokenOk;

  const other = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const guest = await other.newPage();
  const guestToken = guest.waitForResponse((r) => r.url().endsWith("/api/realtime/token") && r.ok());
  await guest.goto(`/d/${id}?invite=${encodeURIComponent(shareToken)}`);
  await guestToken;
  const box = '[data-testid="sketch-canvas-host"] rect[stroke="#DADCE2"][rx="16"]';
  await expect(guest.locator(box)).toHaveCount(0);

  await page.getByRole("group", { name: "Board view" }).getByRole("button", { name: "Canvas" }).click();
  await page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Box" }).click();
  const b = (await page.getByRole("application", { name: /Board canvas/ }).boundingBox())!;
  const x = b.x + b.width * 0.5;
  const y = b.y + b.height * 0.35;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 140, y + 80, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(box)).toHaveCount(1);

  await expect(guest.locator(box)).toHaveCount(1, { timeout: 15_000 });
  await other.close();
});
