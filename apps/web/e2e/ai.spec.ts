import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, seedProfile, test } from "./fixtures";

/** One of Agent A's hand-written model responses (ADR-020), replayed by createFixtureTransport. */
const FIXTURE = readFileSync(resolve(__dirname, "../../../packages/ai/src/diagram/__tests__/fixtures/goa-trip.json"), "utf8");

type Scene = { sceneData: { elements: Array<{ type: string; text?: string; isDeleted?: boolean; customData?: Record<string, unknown> }> } };

test("Make a diagram runs A's engine: pause, skip, replay, undo, autosave", async ({ page, boards }, info) => {
  test.skip(info.project.name === "mobile", "the diagram panel is a desktop flow in Wave 1");
  await seedProfile(page, null, { useCase: "personal" });
  const id = await boards.create("Goa");
  await page.addInitScript((raw) => {
    (window as unknown as { __sketchdocDiagramFixture: string[] }).__sketchdocDiagramFixture = [raw];
  }, FIXTURE);
  await page.goto(`/d/${id}`);
  await page.getByRole("group", { name: "Board view" }).getByRole("button", { name: "Canvas" }).click();
  await page.getByTestId("ai-create-trigger").click();
  const panel = page.getByTestId("ai-studio-panel");
  await panel.getByRole("textbox", { name: "What should the diagram show?" }).fill("Plan a 3-day Goa trip");
  await panel.getByRole("button", { name: "Generate" }).click();

  await panel.getByRole("button", { name: "Pause construction" }).click();
  await expect(panel.getByRole("button", { name: "Resume construction" })).toBeVisible();
  await panel.getByRole("button", { name: "Resume construction" }).click();
  await panel.getByRole("button", { name: "Skip animation" }).click();
  await expect(panel.getByRole("button", { name: "Replay" })).toBeVisible();

  const host = page.getByTestId("sketch-canvas-host");
  await expect(host.getByText("Fort Aguada").first()).toBeVisible();

  const agentTexts = async () => {
    const res = await page.request.get(`/api/drawings/${id}`);
    const scene = (await res.json()) as Scene;
    return scene.sceneData.elements.filter((e) => !e.isDeleted && e.customData?.createdBy === "agent" && e.type === "text").length;
  };
  await expect.poll(agentTexts, { timeout: 20_000 }).toBeGreaterThan(8);

  await panel.getByRole("button", { name: "Replay" }).click();
  await expect(panel.getByRole("button", { name: "Replay" })).toBeVisible({ timeout: 15_000 });
  await expect(host.getByText("Fort Aguada").first()).toBeVisible();

  await panel.getByRole("button", { name: "Undo" }).click();
  await expect(host.getByText("Fort Aguada")).toHaveCount(0);
  await expect.poll(agentTexts, { timeout: 20_000 }).toBe(0);
});
