import { expect, seedProfile, test } from "./fixtures";

const JARGON = /\b(spec|node|nodes|edge|edges|ops|tickets?|BYOK)\b/i;

for (const [useCase, headline] of [
  ["team", "What are we shipping?"],
  ["business", "What are we working on today?"],
  ["research", "What are you researching?"],
] as const) {
  test(`headline follows the ${useCase} mode, with no jargon`, async ({ page, boards }) => {
    await seedProfile(page, null, { useCase });
    await boards.create("Weekly plan");
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(headline);
    await expect(page.getByText("Weekly plan").first()).toBeVisible();
    expect(await page.locator("main, body").first().innerText()).not.toMatch(JARGON);
  });
}

test("tech mode uses technical words", async ({ page, boards }) => {
  await seedProfile(page, null, { useCase: "tech", field: "Backend" });
  await boards.create("Checkout");
  await page.goto("/");
  await expect(page.getByRole("button", { name: "/system-design" })).toBeVisible();
  await expect(page.getByText("no spec")).toBeVisible();
});

test("Make a board opens a new board with the prompt handed over", async ({ page }) => {
  await seedProfile(page, null, { useCase: "study", field: "Biology" });
  await page.goto("/");
  await page.getByRole("button", { name: "/krebs-cycle" }).click();
  await page.getByRole("button", { name: "Make a board" }).click();
  await expect(page).toHaveURL(/\/d\//);
  await expect(page.getByRole("group", { name: "Board view" })).toBeVisible();
  const id = page.url().split("/d/")[1]!.split("?")[0]!;
  await page.request.post(`/api/drawings/${id}/trash`);
});
