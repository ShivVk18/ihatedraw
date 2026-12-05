import AxeBuilder from "@axe-core/playwright";
import { expect, sampleElements, seedProfile, test } from "./fixtures";

async function audit(page: import("@playwright/test").Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  return serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`);
}

test("welcome, dashboard, settings and board have no serious axe violations", async ({ page, boards }) => {
  await page.goto("/welcome");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await audit(page)).toEqual([]);

  await seedProfile(page, null, { useCase: "study", field: "Biology" });
  const id = await boards.create("Cells", sampleElements());
  for (const url of ["/", "/settings", `/d/${id}`]) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    expect(await audit(page), url).toEqual([]);
  }
});
