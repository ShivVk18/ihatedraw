import { expect, sampleElements, test } from "./fixtures";

test("no handwriting and the Outpost type and canvas", async ({ page, boards }) => {
  const id = await boards.create("Look", sampleElements());
  await page.goto(`/d/${id}`);
  await expect(page.getByText("Needs sunlight and water").first()).toBeVisible();
  const fonts = await page.evaluate(() => {
    const families = new Set<string>();
    for (const el of Array.from(document.querySelectorAll("body *"))) families.add(getComputedStyle(el).fontFamily);
    for (const el of Array.from(document.querySelectorAll("text, [font-family]"))) families.add(el.getAttribute("font-family") ?? "");
    return [...families].join(" | ");
  });
  expect(fonts).not.toMatch(/kalam|caveat|comic sans|virgil/i);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--font-kalam"))).toBe("");
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/Inter Tight/i);
  const canvasBg = await page.locator(".ihd-canvas").first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(canvasBg).not.toBe("rgba(0, 0, 0, 0)");
});
