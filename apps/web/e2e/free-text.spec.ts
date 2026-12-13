import type { Page } from "@playwright/test";
import { expect, sampleElements, test } from "./fixtures";

/** Text can be typed anywhere on the board, with no shape around it. */

type El = { type: string; text?: string; containerId?: string | null; isDeleted?: boolean };
const freeTexts = async (page: Page, board: string) => {
  const res = (await (await page.request.get(`/api/drawings/${board}`)).json()) as { sceneData: { elements: El[] } };
  return res.sceneData.elements.filter((e) => e.type === "text" && !e.containerId && !e.isDeleted).map((e) => e.text);
};
const emptySpot = async (page: Page) => {
  const box = (await page.getByTestId("sketch-canvas-host").boundingBox())!;
  return { x: box.x + 300, y: box.y + box.height * 0.6 };
};

test.describe("free text", () => {
  test.skip(({ isMobile }) => isMobile, "uses the keyboard and mouse");

  for (const how of ["T", "toolbar", "double-click"] as const) {
    test(`${how}: type on the board, saved without a box; one undo removes it`, async ({ page, boards }) => {
      const id = await boards.create("Text", sampleElements());
      await page.goto(`/d/${id}`);
      const host = page.getByTestId("sketch-canvas-host");
      await expect(host.locator("text").first()).toBeVisible();
      const before = await freeTexts(page, id);
      const { x, y } = await emptySpot(page);
      if (how === "T") await page.keyboard.press("t");
      if (how === "toolbar") await page.getByRole("button", { name: /^Text/ }).first().click();
      if (how === "double-click") await page.mouse.dblclick(x, y);
      else await page.mouse.click(x, y);

      await expect(host.getByRole("textbox")).toBeFocused();
      await page.keyboard.type("Ask the team");
      await page.keyboard.press("Enter");
      await page.keyboard.type("about pricing");
      await page.keyboard.press("Escape");
      await expect(host.getByText("Ask the team")).toBeVisible();
      await expect(page.getByRole("button", { name: /^Text/ }).first()).toHaveAttribute("aria-pressed", "false");
      await expect.poll(() => freeTexts(page, id)).toEqual([...before, "Ask the team\nabout pricing"]);

      await page.keyboard.press("ControlOrMeta+z");
      await expect(host.getByText("Ask the team")).toHaveCount(0);
      await expect.poll(() => freeTexts(page, id)).toEqual(before);
    });
  }

  test("clicking away without typing leaves nothing behind", async ({ page, boards }) => {
    const id = await boards.create("Text", sampleElements());
    await page.goto(`/d/${id}`);
    const host = page.getByTestId("sketch-canvas-host");
    await expect(host.locator("text").first()).toBeVisible();
    const before = await host.locator("text").count();
    const { x, y } = await emptySpot(page);
    await page.keyboard.press("t");
    await page.mouse.click(x, y);
    await expect(host.getByRole("textbox")).toBeFocused();
    await page.mouse.click(x + 120, y + 60);
    await expect(host.getByRole("textbox")).toHaveCount(0);
    await expect(host.locator("text")).toHaveCount(before);
  });
});

test.describe("text in a box", () => {
  test.skip(({ isMobile }) => isMobile, "uses the keyboard and mouse");

  const shape = (id: string, type: string, x: number, y: number, width: number, height: number) => ({
    id, type, x, y, width, height, angle: 0, strokeColor: "#2F5BFF", backgroundColor: "#EEF1FF", fillStyle: "solid", strokeWidth: 1.5,
    strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1,
    isDeleted: false, boundElements: null, updated: 1, link: null, locked: false,
  });
  type Placed = { id: string; type: string; x: number; y: number; height: number; text?: string; containerId?: string | null; frameId?: string | null };
  const load = async (page: Page, board: string) =>
    ((await (await page.request.get(`/api/drawings/${board}`)).json()) as { sceneData: { elements: Placed[] } }).sceneData.elements;
  const drag = async (page: Page, x: number, y: number, dx: number, dy: number) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y + dy / 2);
    await page.mouse.move(x + dx, y + dy);
    await page.mouse.up();
  };

  test("T inside a box writes its label: it wraps, the box grows, they move together", async ({ page, boards }) => {
    const id = await boards.create("Box", [shape("box", "rectangle", 120, 180, 160, 70)]);
    await page.goto(`/d/${id}`);
    const host = page.getByTestId("sketch-canvas-host");
    const rect = host.locator('rect[stroke="#2F5BFF"]');
    await expect(rect).toBeVisible();
    const b = (await rect.boundingBox())!;
    await page.keyboard.press("t");
    await page.mouse.click(b.x + 20, b.y + 15);
    await expect(host.getByRole("textbox")).toBeFocused();
    const text = "Customers pay here before the order ships to their home address";
    await page.keyboard.type(text);
    await page.keyboard.press("Escape");

    const label = host.locator("text", { hasText: "Customers" });
    expect(await label.locator("tspan").count()).toBeGreaterThan(2);
    const [box, words] = [(await rect.boundingBox())!, (await label.boundingBox())!];
    expect(box.height).toBeGreaterThan(b.height);
    expect(words.x).toBeGreaterThanOrEqual(box.x);
    expect(words.x + words.width).toBeLessThanOrEqual(box.x + box.width);
    expect(words.y).toBeGreaterThanOrEqual(box.y);
    expect(words.y + words.height).toBeLessThanOrEqual(box.y + box.height);
    await expect.poll(async () => (await load(page, id)).find((e) => e.text === text)?.containerId).toBe("box");

    await drag(page, box.x + 8, box.y + 8, 90, 60);
    const [box2, words2] = [(await rect.boundingBox())!, (await label.boundingBox())!];
    expect(Math.round(box2.x - box.x)).toBe(90);
    expect(Math.round(words2.x - words.x)).toBe(90);
    expect(Math.round(words2.y - words.y)).toBe(60);
  });

  test("T inside a box that holds shapes writes where you click and follows it until dragged out", async ({ page, boards }) => {
    const id = await boards.create("Area", [shape("area", "rectangle", 110, 160, 420, 300), shape("in", "rectangle", 130, 180, 120, 60)]);
    await page.goto(`/d/${id}`);
    const host = page.getByTestId("sketch-canvas-host");
    const area = host.locator('rect[stroke="#2F5BFF"]').first();
    await expect(area).toBeVisible();
    const a = (await area.boundingBox())!;
    await page.keyboard.press("t");
    await page.mouse.click(a.x + 200, a.y + 180);
    await page.keyboard.type("Back office");
    await page.keyboard.press("Escape");
    const note = host.locator("text", { hasText: "Back office" });
    const at = (await note.boundingBox())!;
    expect(Math.abs(at.x - (a.x + 200))).toBeLessThan(6);
    await expect.poll(async () => (await load(page, id)).find((e) => e.text === "Back office")?.frameId).toBe("area");

    await drag(page, a.x + 300, a.y + 280, 30, 20);
    expect(Math.round((await note.boundingBox())!.x - at.x)).toBe(30);

    const n = (await note.boundingBox())!;
    await drag(page, n.x + 10, n.y + 8, 20, 160);
    await expect.poll(async () => (await load(page, id)).find((e) => e.text === "Back office")?.frameId).toBeNull();
  });

  test("clicking into a box and away again leaves no empty label", async ({ page, boards }) => {
    const id = await boards.create("Box", [shape("box", "sticky", 120, 180, 160, 120)]);
    await page.goto(`/d/${id}`);
    const host = page.getByTestId("sketch-canvas-host");
    await expect(host.locator('path[stroke="#2F5BFF"]')).toBeVisible();
    const b = (await host.locator('path[stroke="#2F5BFF"]').boundingBox())!;
    await page.mouse.dblclick(b.x + 60, b.y + 50);
    await expect(host.getByRole("textbox")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(host.getByRole("textbox")).toHaveCount(0);
    await expect(host.locator("text")).toHaveCount(0);
  });
});
