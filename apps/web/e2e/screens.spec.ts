import { resolve } from "node:path";
import { test, diagramElements, sampleElements, seedProfile } from "./fixtures";
import type { Page } from "@playwright/test";

/**
 * Screenshots of every screen at both widths (run with E2E_SCREENS=1).
 * Files go to e2e/screens/ (gitignored) or SCREENS_DIR.
 */
const dir = process.env.SCREENS_DIR ?? resolve(__dirname, "screens");

async function shot(page: Page, name: string, project: string, fullPage = false) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${dir}/${name}-${project}.png`, fullPage, animations: "disabled", caret: "hide" });
}

test.describe("@screens", () => {
  test("workspace pages and board", async ({ page, boards }, info) => {
    await seedProfile(page, null, { useCase: "study", field: "Biology", level: "college", displayName: "Asha" });
    const id = await boards.create("Photosynthesis", sampleElements());
    const p = info.project.name;
    for (const [name, url] of [["dashboard", "/"], ["boards", "/recent"], ["projects", "/projects"], ["settings", "/settings"]] as const) {
      await page.goto(url);
      await shot(page, name, p, p === "mobile");
    }
    for (const view of ["split", "canvas", "doc"] as const) {
      await page.goto(`/d/${id}`);
      await page.getByRole("group", { name: "Board view" }).waitFor();
      if (view !== "split") await page.getByRole("group", { name: "Board view" }).getByRole("button").nth(view === "canvas" ? 0 : 2).click();
      await shot(page, `board-${view}`, p);
    }
  });

  test("welcome and tech mode", async ({ page, boards }, info) => {
    const p = info.project.name;
    await page.goto("/welcome");
    await shot(page, "welcome", p);
    await seedProfile(page, null, { useCase: "tech", field: "Payments", level: "professional" });
    const id = await boards.create("Checkout flow", diagramElements());
    await page.goto("/");
    await shot(page, "dashboard-tech", p, p === "mobile");
    await page.goto(`/d/${id}`);
    await page.getByRole("group", { name: "Board view" }).waitFor();
    await shot(page, "board-tech-split", p);
  });
});
