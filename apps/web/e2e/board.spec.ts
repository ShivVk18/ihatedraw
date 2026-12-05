import { expect, sampleElements, seedProfile, test } from "./fixtures";

test("top bar, view switch and doc panel labels (study)", async ({ page, boards }, info) => {
  await seedProfile(page, null, { useCase: "study" });
  const id = await boards.create("Photosynthesis", sampleElements());
  await page.goto(`/d/${id}`);
  const views = page.getByRole("group", { name: "Board view" });
  await expect(views.getByRole("button")).toHaveText(["Canvas", "Split", "Notes"]);
  await expect(page.getByRole("link", { name: "SketchDoc home" }).or(page.getByRole("link", { name: /Back to/ })).first()).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "synced" })).toBeVisible();
  if (info.project.name === "desktop") await expect(page.getByRole("button", { name: "Export" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Share" })).toBeVisible();
  await expect(page.getByText("Notes · linked to canvas")).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy as checklist" })).toBeVisible();

  await views.getByRole("button", { name: "Canvas" }).click();
  await expect(page.getByRole("complementary", { name: "Notes" })).toBeHidden();
  await views.getByRole("button", { name: "Notes" }).click();
  await expect(page.getByRole("complementary", { name: "Notes" })).toBeVisible();
});

test("tech mode shows the spec words", async ({ page, boards }) => {
  await seedProfile(page, null, { useCase: "tech" });
  const id = await boards.create("Checkout", sampleElements());
  await page.goto(`/d/${id}`);
  await expect(page.getByRole("group", { name: "Board view" }).getByRole("button")).toHaveText(["Canvas", "Split", "Spec"]);
  await expect(page.getByText("Spec · linked to canvas")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create tickets" })).toBeVisible();
});

test("draw a box from the tool dock, autosave, reload", async ({ page, boards }) => {
  await seedProfile(page, null, { useCase: "personal" });
  const id = await boards.create("Trip");
  await page.goto(`/d/${id}`);
  await page.getByRole("group", { name: "Board view" }).getByRole("button", { name: "Canvas" }).click();
  const tools = page.getByRole("toolbar", { name: "Tools" });
  await tools.getByRole("button", { name: "Box" }).click();
  await expect(tools.getByRole("button", { name: "Box" })).toHaveAttribute("aria-pressed", "true");
  const canvas = page.getByRole("application", { name: /Board canvas/ });
  const b = (await canvas.boundingBox())!;
  const x = b.x + b.width * 0.55;
  const y = b.y + b.height * 0.3;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 120, y + 70, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(
      async () => {
        const res = await page.request.get(`/api/drawings/${id}`);
        const scene = (await res.json()) as { sceneData?: { elements?: Array<{ type: string; isDeleted?: boolean }> } };
        return (scene.sceneData?.elements ?? []).filter((e) => e.type === "rectangle" && !e.isDeleted).length;
      },
      { timeout: 20_000 },
    )
    .toBe(1);
  await page.reload();
  await expect(page.locator('[data-testid="sketch-canvas-host"] rect, [data-testid="sketch-canvas-host"] path').first()).toBeAttached();
});

test("keyboard: R picks the Box tool; arrows move along the dock", async ({ page, boards }, info) => {
  test.skip(info.project.name === "mobile", "keyboard shortcuts are a desktop check");
  const id = await boards.create("Keys");
  await page.goto(`/d/${id}`);
  const tools = page.getByRole("toolbar", { name: "Tools" });
  await page.getByRole("application", { name: /Board canvas/ }).click({ position: { x: 400, y: 300 } });
  await page.keyboard.press("r");
  await expect(tools.getByRole("button", { name: "Box" })).toHaveAttribute("aria-pressed", "true");
  await tools.getByRole("button", { name: "Select" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(tools.getByRole("button", { name: "Pan" })).toBeFocused();
});
