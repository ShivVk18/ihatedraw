import { expect, test } from "./fixtures";

test("first visit asks what SketchDoc is for, then greets by mode and field", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole("heading", { name: "What do you mostly use SketchDoc for?" })).toBeVisible();
  await page.getByText("Study", { exact: true }).click();
  await page.getByLabel("What should we call you? (optional)").fill("Asha");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Biology" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByText("College", { exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByText("English", { exact: true }).first().click();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What are you learning today, Asha?");
  await expect(page.getByRole("button", { name: "/krebs-cycle" })).toBeVisible();
});

test("every step can be skipped", async ({ page }) => {
  await page.goto("/welcome");
  await page.getByRole("button", { name: "Skip setup" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What are we working on today?");
});
