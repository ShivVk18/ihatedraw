import { diagramElements, expect, sampleElements, seedProfile, test } from "./fixtures";

test("no handwriting and the SketchDoc type and canvas", async ({ page, boards }) => {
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

test("renders Agent A's diagram pieces: pill, label chip, numbered pin, weights", async ({ page, boards }) => {
  await seedProfile(page, null, { useCase: "tech" });
  const id = await boards.create("Diagram", diagramElements());
  await page.goto(`/d/${id}`);
  const host = page.getByTestId("sketch-canvas-host");
  const pill = host.locator('rect[rx="28"]');
  await expect(pill.first()).toBeAttached();
  const chip = host.locator("text", { hasText: "if paid" });
  await expect(chip).toHaveAttribute("font-weight", "500");
  await expect(host.locator("rect[stroke='#E1E2E7']").first()).toBeAttached();
  await expect(host.locator("ellipse").first()).toBeAttached();
  await expect(host.locator("text", { hasText: /^1$/ })).toHaveAttribute("font-weight", "700");
  await expect(host.locator("text", { hasText: "Start" })).toHaveAttribute("font-weight", "600");
});
