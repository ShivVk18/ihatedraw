import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Page, Request } from "@playwright/test";
import { expect, seedProfile, test, type BoardFactory } from "./fixtures";

/**
 * The AI bar ("Two-tier dark") and Pip. Gemini is mocked at the network layer:
 * the key check (GET models?pageSize=1) and generateContent, which answers with
 * one of Agent A's hand-written model responses (ADR-020) after a short delay
 * so the thinking state is observable. The key itself never leaves the page.
 */
const FIXTURE = readFileSync(resolve(__dirname, "../../../packages/ai/src/diagram/__tests__/fixtures/goa-trip.json"), "utf8");
const GOOD_KEY = "AIzaE2eGoodKey4F2a";
const PROMPT = "Plan a 3-day Goa trip";

type Scene = { sceneData: { elements: Array<{ type: string; text?: string; isDeleted?: boolean; customData?: Record<string, unknown> }> } };
type GenerateBehaviour = { kind: "ok"; delayMs: number } | { kind: "status"; status: number; body: string } | { kind: "offline" };

const sse = (text: string) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`;

/** Mocks Gemini. Returns a setter for what streamGenerateContent does, and the generate requests seen. */
async function mockGemini(page: Page) {
  let behaviour: GenerateBehaviour = { kind: "ok", delayMs: 1200 };
  const requests: Request[] = [];
  await page.route(/generativelanguage\.googleapis\.com\/v1beta\/models\?/, (route) => {
    const key = route.request().headers()["x-goog-api-key"];
    return key === GOOD_KEY
      ? route.fulfill({ status: 200, json: { models: [{ name: "models/gemini-3.6-flash" }] } })
      : route.fulfill({ status: 400, json: { error: { code: 400, message: "API key not valid. Please pass a valid API key.", details: [{ reason: "API_KEY_INVALID" }] } } });
  });
  await page.route(/generativelanguage\.googleapis\.com\/v1beta\/models\/[^?]+:streamGenerateContent/, async (route) => {
    requests.push(route.request());
    const b = behaviour;
    if (b.kind === "offline") return route.abort("internetdisconnected");
    if (b.kind === "status") return route.fulfill({ status: b.status, body: b.body, contentType: "application/json" });
    await new Promise((r) => setTimeout(r, b.delayMs));
    return route.fulfill({ status: 200, contentType: "text/event-stream", body: sse(FIXTURE) });
  });
  return {
    set: (next: GenerateBehaviour) => {
      behaviour = next;
    },
    requests,
  };
}

async function openBoard(page: Page, boards: BoardFactory, title: string) {
  await seedProfile(page, null, { useCase: "personal" });
  const id = await boards.create(title);
  await page.goto(`/d/${id}`);
  await page.getByRole("group", { name: "Board view" }).getByRole("button", { name: "Canvas" }).click();
  return id;
}

/** Adds the key through the settings chip's popover. */
async function addKey(page: Page) {
  const bar = page.getByTestId("ai-bar");
  await bar.getByTestId("ai-settings-chip").click();
  await page.getByTestId("ai-settings-key").getByRole("button", { name: "Add key" }).click();
  await expect(bar).toHaveAttribute("data-state", "key");
  await bar.getByTestId("ai-key-input").fill(GOOD_KEY);
  await bar.getByRole("button", { name: "Save" }).click();
  await expect(bar).toHaveAttribute("data-state", "empty");
  await expect(bar.getByTestId("ai-settings-chip")).toHaveAttribute("data-key-state", "ok");
}

async function send(page: Page, prompt = PROMPT) {
  const input = page.getByTestId("ai-bar-input");
  await input.fill(prompt);
  await input.press("Enter");
}

test.describe("AI bar", () => {
  test.skip(({ isMobile }) => isMobile, "the drawing flow is checked on desktop");

  test("empty: one-line placeholder, disabled Generate, amber key dot, Diagram output", async ({ page, boards }) => {
    await openBoard(page, boards, "Empty");
    const bar = page.getByTestId("ai-bar");
    await expect(page.getByTestId("ai-studio-panel")).toHaveCount(0);
    await expect(bar).toHaveAttribute("data-state", "empty");
    await expect(bar.getByTestId("ai-bar-input")).toHaveAttribute("placeholder", "Ask SketchDoc to draw, explain or organise…");
    await expect(bar.getByTestId("ai-generate")).toBeDisabled();
    await expect(bar.getByTestId("ai-generate")).toHaveCSS("background-color", "rgb(42, 45, 53)");
    await expect(bar.getByTestId("ai-settings-chip")).toHaveAttribute("data-key-state", "none");
    await expect(bar.getByTestId("ai-settings-chip")).toContainText("Gemini 3.6 Flash");
    await expect(bar.getByTestId("ai-settings-chip")).toContainText("Fast");
    await expect(bar.getByTestId("ai-output-picker")).toHaveText("Diagram");
    // The old separate pill and key chip are gone.
    await expect(bar.getByRole("radiogroup", { name: "Quality" })).toHaveCount(0);
    await expect(bar.getByTestId("ai-key-chip")).toHaveCount(0);
    const box = await bar.boundingBox();
    expect(box!.width).toBeLessThanOrEqual(680);
  });

  test("typing: Generate turns blue, focus ring, grows to 4 lines then scrolls", async ({ page, boards }) => {
    await openBoard(page, boards, "Typing");
    const bar = page.getByTestId("ai-bar");
    const input = bar.getByTestId("ai-bar-input");
    await input.click();
    await expect(bar).toHaveCSS("outline-color", "rgb(47, 91, 255)");
    await input.fill("One line");
    await expect(bar).toHaveAttribute("data-state", "typing");
    await expect(bar.getByTestId("ai-generate")).toBeEnabled();
    await expect(bar.getByTestId("ai-generate")).toHaveCSS("background-color", "rgb(47, 91, 255)");
    const oneLine = (await input.boundingBox())!.height;
    await input.fill("1\n2\n3\n4\n5\n6\n7");
    const tall = (await input.boundingBox())!.height;
    expect(tall).toBeGreaterThan(oneLine * 3);
    expect(tall).toBeLessThanOrEqual(96 + 1);
    expect(await input.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    // Shift+Enter is a new line, not a send.
    await input.fill("a");
    await input.press("Shift+Enter");
    await expect(input).toHaveValue("a\n");
    await expect(bar).toHaveAttribute("data-state", "typing");
    await page.getByTestId("sketch-canvas-host").click({ position: { x: 500, y: 200 } });
    await expect(bar).toHaveCSS("outline-color", "rgba(0, 0, 0, 0)");
  });

  test("no key: Generate morphs both rows into key entry; a bad key shakes; a good key sends", async ({ page, boards }) => {
    await mockGemini(page);
    await openBoard(page, boards, "Goa key");
    const bar = page.getByTestId("ai-bar");
    const input = bar.getByTestId("ai-bar-input");

    await input.fill(PROMPT);
    await bar.getByTestId("ai-generate").click();
    await expect(bar).toHaveAttribute("data-state", "key");
    await expect(bar.getByTestId("ai-key-input")).toBeFocused();
    await expect(bar.getByTestId("ai-key-note")).toContainText("in-memory only · never saved");
    await expect(bar.getByRole("link", { name: "Get a free key ↗" })).toHaveAttribute("href", "https://aistudio.google.com/apikey");

    // Esc leaves key mode without saving; focus and the prompt come back.
    await page.keyboard.press("Escape");
    await expect(bar).toHaveAttribute("data-state", "typing");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(PROMPT);

    await input.press("Enter");
    await expect(bar).toHaveAttribute("data-state", "key");
    await bar.getByTestId("ai-key-input").fill("AIzaWrongKey");
    await bar.getByRole("button", { name: "Save" }).click();
    await expect(bar.getByText("That key didn't work — check it and try again")).toBeVisible();
    await expect(bar).toHaveAttribute("data-state", "key");

    await bar.getByTestId("ai-key-input").fill(GOOD_KEY);
    await bar.getByRole("button", { name: "Save" }).click();
    // The pending prompt is sent at once.
    await expect(bar).toHaveAttribute("data-state", "generating");
    await expect(page.getByTestId("ai-action-row")).toBeVisible({ timeout: 30_000 });
    await expect(bar.getByTestId("ai-settings-chip")).toHaveAttribute("data-key-state", "ok");
    await expect(page.getByTestId("sketch-canvas-host").getByText("Fort Aguada").first()).toBeVisible();

    await bar.getByTestId("ai-settings-chip").click();
    await expect(page.getByTestId("ai-settings-key")).toContainText("•••• 4F2a");

    // The key is held in memory only.
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie);
    expect(stored).not.toContain(GOOD_KEY);
  });

  test("generating: Pip, status with prompt, Pause/Resume, progress line, lime ring, Stop", async ({ page, boards }) => {
    const gemini = await mockGemini(page);
    await openBoard(page, boards, "Goa gen");
    await addKey(page);
    const bar = page.getByTestId("ai-bar");
    gemini.set({ kind: "ok", delayMs: 1500 });
    await send(page);

    await expect(bar).toHaveAttribute("data-state", "generating");
    await expect(bar).toHaveCSS("box-shadow", /rgba\(200, 244, 90, 0\.35\) 0px 0px 0px 2px/);
    await expect(bar.getByTestId("ai-bar-status")).toHaveText(`Thinking… · ${PROMPT}`);
    await expect(bar.getByTestId("ai-progress-line")).toBeVisible();
    await expect(bar.getByTestId("ai-bar-tools")).toHaveCount(0);
    await expect(bar.getByRole("button", { name: "Pause" })).toBeDisabled();

    await expect(bar.getByTestId("ai-bar-status")).toHaveText(new RegExp(`^Drawing (card \\d+|\\d+ of \\d+ cards) · ${PROMPT}$`), { timeout: 15_000 });
    await bar.getByRole("button", { name: "Pause" }).click();
    await expect(bar.getByTestId("ai-bar-status")).toHaveText(`Paused · ${PROMPT}`);
    await expect(page.getByTestId("pip")).toHaveAttribute("data-pip-phase", "paused");
    await bar.getByRole("button", { name: "Resume" }).click();
    await expect(page.getByTestId("pip")).toHaveAttribute("data-pip-phase", "drawing");

    await bar.getByRole("button", { name: "Stop" }).click();
    await expect(bar).toHaveAttribute("data-state", "empty");
    await expect(page.getByTestId("pip")).toHaveCount(0);
  });

  test("settings chip: quality, model and key live in one popover", async ({ page, boards }) => {
    await mockGemini(page);
    await openBoard(page, boards, "Settings");
    const bar = page.getByTestId("ai-bar");
    const chip = bar.getByTestId("ai-settings-chip");
    await chip.click();
    const pop = page.getByTestId("ai-settings-popover");
    await expect(pop).toBeVisible();
    // Anchored above the bar.
    const popBox = (await pop.boundingBox())!;
    expect(popBox.y + popBox.height).toBeLessThanOrEqual((await bar.boundingBox())!.y + 1);
    await pop.getByRole("radio", { name: "Detailed" }).click();
    await expect(chip).toContainText("Detailed");
    await pop.getByRole("radio", { name: "Gemini 3.1 Pro" }).click();
    await expect(chip).toContainText("Gemini 3.1 Pro");
    await expect(page.getByTestId("ai-settings-key")).toContainText("No key yet");
    await expect(page.getByTestId("ai-settings-key")).toContainText("in memory only");
    await page.keyboard.press("Escape");

    await addKey(page);
    await chip.click();
    await page.getByTestId("ai-settings-key").getByRole("button", { name: "Clear" }).click();
    await expect(chip).toHaveAttribute("data-key-state", "none");
  });

  test("output picker forces the kind; attachments go to Gemini inline", async ({ page, boards }) => {
    const gemini = await mockGemini(page);
    gemini.set({ kind: "ok", delayMs: 0 });
    await openBoard(page, boards, "Outputs");
    await addKey(page);
    const bar = page.getByTestId("ai-bar");

    await bar.getByTestId("ai-output-picker").click();
    await page.getByRole("menuitemradio", { name: "Timeline" }).click();
    await expect(bar.getByTestId("ai-output-picker")).toHaveText("Timeline");

    await bar.getByTestId("ai-attach-input").setInputFiles({ name: "itinerary.txt", mimeType: "text/plain", buffer: Buffer.from("Day 1: Panaji") });
    await expect(bar.getByText("itinerary.txt")).toBeVisible();

    await send(page);
    await expect(page.getByTestId("ai-action-row")).toBeVisible({ timeout: 30_000 });
    const body = gemini.requests[0]!.postDataJSON() as {
      contents: Array<{ parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> }>;
      generationConfig: { responseJsonSchema?: { properties: { kind: { enum: string[] } } } };
    };
    expect(body.generationConfig.responseJsonSchema!.properties.kind.enum).toEqual(["timeline"]);
    expect(body.contents[0]!.parts[0]!.inlineData).toEqual({ mimeType: "text/plain", data: Buffer.from("Day 1: Panaji").toString("base64") });
    // Attachments are cleared once sent.
    await expect(bar.getByText("itinerary.txt")).toHaveCount(0);
  });

  test("Pip thinks, draws each card, pauses on click, skips on Shift+click; replay; undo", async ({ page, boards }) => {
    await mockGemini(page);
    const id = await openBoard(page, boards, "Goa");
    await addKey(page);
    const host = page.getByTestId("sketch-canvas-host");

    await send(page);
    const pip = page.getByTestId("pip");
    await expect(pip).toHaveAttribute("data-pip-phase", "thinking");
    await expect(page.getByTestId("pip-layer").getByText("thinking…")).toBeVisible();
    await expect(page.getByTestId("pip-beacon")).toBeVisible();

    await expect(pip).toHaveAttribute("data-pip-phase", "drawing", { timeout: 15_000 });
    await expect(page.getByTestId("ai-bar-live")).toHaveText(/Drawing/);
    // Pip is moving: dispatch instead of waiting for it to be still.
    await pip.dispatchEvent("click");
    await expect(pip).toHaveAttribute("data-pip-phase", "paused");
    await expect(pip).toHaveAccessibleName("Resume drawing");
    await pip.click();
    await expect(pip).toHaveAttribute("data-pip-phase", "drawing");
    await pip.dispatchEvent("click", { shiftKey: true });

    const row = page.getByTestId("ai-action-row");
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(row.getByTestId("ai-timings")).toHaveText(/1st card \d+\.\ds · Total \d+\.\ds/);
    await expect(pip).toHaveCount(0);
    await expect(host.getByText("Fort Aguada").first()).toBeVisible();

    const agentTexts = async () => {
      const res = await page.request.get(`/api/drawings/${id}`);
      const scene = (await res.json()) as Scene;
      return scene.sceneData.elements.filter((e) => !e.isDeleted && e.customData?.createdBy === "agent" && e.type === "text").length;
    };
    await expect.poll(agentTexts, { timeout: 20_000 }).toBeGreaterThan(8);

    await row.getByRole("button", { name: "Replay" }).click();
    await expect(pip).toBeVisible();
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(host.getByText("Fort Aguada").first()).toBeVisible();

    await row.getByRole("button", { name: "Undo" }).click();
    await expect(pip).toHaveCount(0);
    await expect(host.getByText("Fort Aguada")).toHaveCount(0);
    await expect.poll(agentTexts, { timeout: 20_000 }).toBe(0);
  });

  test("cards appear while Gemini is still writing, then settle into the finished diagram", async ({ page, boards }) => {
    await mockGemini(page);
    // page.route can only answer in one piece, so stream from inside the page.
    const cut = FIXTURE.indexOf("}", FIXTURE.indexOf("}", FIXTURE.indexOf('"nodes"')) + 1) + 1;
    await page.addInitScript(
      ([start, rest]) => {
        const real = window.fetch;
        window.fetch = (input, init) => {
          if (!String(input).includes(":streamGenerateContent")) return real(input, init);
          const enc = new TextEncoder();
          const body = new ReadableStream({
            start(c) {
              c.enqueue(enc.encode(start));
              (window as unknown as { finishAnswer(): void }).finishAnswer = () => {
                c.enqueue(enc.encode(rest));
                c.close();
              };
            },
          });
          return Promise.resolve(new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } }));
        };
      },
      [sse(FIXTURE.slice(0, cut)), sse(FIXTURE.slice(cut))] as const,
    );
    const id = await openBoard(page, boards, "Goa stream");
    await addKey(page);
    await send(page);
    const bar = page.getByTestId("ai-bar");
    const nodes = (JSON.parse(FIXTURE) as { nodes: Array<{ label: string }> }).nodes;
    const host = page.getByTestId("sketch-canvas-host");
    await expect(host.getByText(nodes[0]!.label).first()).toBeVisible();
    await expect(bar.getByTestId("ai-bar-status")).toHaveText(`Drawing card 2 · ${PROMPT}`);
    await expect(host.getByText(nodes.at(-1)!.label)).toHaveCount(0);

    await page.evaluate(() => (window as unknown as { finishAnswer(): void }).finishAnswer());
    await expect(page.getByTestId("ai-action-row")).toBeVisible({ timeout: 15_000 });
    const cards = async () => {
      const scene = (await (await page.request.get(`/api/drawings/${id}`)).json()) as Scene;
      return scene.sceneData.elements.filter((e) => !e.isDeleted && e.customData?.role === "node").length;
    };
    await expect.poll(cards, { timeout: 20_000 }).toBe(nodes.length);
    // Cards are stacked above the group boxes, not behind them.
    const roles = ((await (await page.request.get(`/api/drawings/${id}`)).json()) as Scene).sceneData.elements.filter((e) => !e.isDeleted).map((e) => e.customData?.role);
    expect(roles.lastIndexOf("group")).toBeLessThan(roles.indexOf("node"));
    // One undo takes the whole diagram away.
    await page.getByTestId("ai-action-row").getByRole("button", { name: "Undo" }).click();
    await expect.poll(cards, { timeout: 20_000 }).toBe(0);
  });

  test("edit prompt refills the bar and typing hides the action row", async ({ page, boards }) => {
    const gemini = await mockGemini(page);
    gemini.set({ kind: "ok", delayMs: 0 });
    await openBoard(page, boards, "Goa edit");
    await addKey(page);
    await send(page);
    const row = page.getByTestId("ai-action-row");
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.getByRole("button", { name: "Edit prompt" }).click();
    await expect(page.getByTestId("ai-bar-input")).toHaveValue(PROMPT);
    await expect(page.getByTestId("ai-bar-input")).toBeFocused();
    await expect(row).toHaveCount(0);
  });

  test("Esc asks once, then stops the drawing", async ({ page, boards }) => {
    const gemini = await mockGemini(page);
    gemini.set({ kind: "ok", delayMs: 4000 });
    await openBoard(page, boards, "Goa stop");
    await addKey(page);
    await send(page);
    await expect(page.getByTestId("pip")).toHaveAttribute("data-pip-phase", "thinking");
    await page.keyboard.press("Escape");
    const bar = page.getByTestId("ai-bar");
    await expect(bar.getByText("Stop drawing?")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pip")).toHaveCount(0);
    await expect(bar.getByText("Stop drawing?")).toHaveCount(0);
    await expect(page.getByTestId("ai-bar-input")).toHaveValue(PROMPT);
  });

  test("wrong key, quota and network errors each explain themselves; a refused key turns the dot red", async ({ page, boards }) => {
    const gemini = await mockGemini(page);
    await openBoard(page, boards, "Goa errors");
    await addKey(page);
    const bar = page.getByTestId("ai-bar");
    const error = bar.getByTestId("ai-bar-error");
    const chip = bar.getByTestId("ai-settings-chip");

    const cases: Array<[GenerateBehaviour, RegExp, string]> = [
      [{ kind: "status", status: 400, body: '{"error":{"message":"API key not valid. API_KEY_INVALID"}}' }, /Gemini refused your key/, "error"],
      [{ kind: "status", status: 429, body: '{"error":{"message":"Resource exhausted"}}' }, /Quota reached/, "ok"],
      [{ kind: "offline" }, /Couldn't reach Gemini/, "ok"],
    ];
    for (const [behaviour, message, keyState] of cases) {
      gemini.set(behaviour);
      await bar.getByTestId("ai-bar-input").fill("");
      await send(page);
      await expect(page.getByTestId("pip")).toHaveAttribute("data-pip-phase", "error");
      await expect(error).toHaveText(message);
      await expect(chip).toHaveAttribute("data-key-state", keyState);
      await expect(page.getByTestId("pip")).toHaveCount(0);
      await expect(bar.getByTestId("ai-bar-input")).toHaveValue(PROMPT);
    }
  });

  test("reduced motion: Pip stays still in the bar with the status and progress line", async ({ page, boards }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const gemini = await mockGemini(page);
    gemini.set({ kind: "ok", delayMs: 2000 });
    await openBoard(page, boards, "Goa calm");
    await addKey(page);
    await send(page);
    const bar = page.getByTestId("ai-bar");
    // The prompt row and the generating row cross-fade for 220 ms; the new one is last.
    await expect(bar.getByTestId("pip-in-bar").last()).toBeVisible();
    await expect(bar.getByTestId("ai-bar-status")).toHaveText(`Thinking… · ${PROMPT}`);
    await expect(bar.getByTestId("ai-progress-line")).toBeVisible();
    await expect(page.getByTestId("pip")).toHaveCount(0);
    await expect(bar.getByTestId("ai-bar-sweep")).toHaveCount(0);
    await expect(page.getByTestId("ai-bar-live")).toHaveText("Done", { timeout: 15_000 });
    await expect(page.getByTestId("pip")).toHaveCount(0);
    await expect(page.getByTestId("ai-action-row")).toBeVisible({ timeout: 10_000 });
  });

  test("phone width: full width minus 16px, the chip shows only the dot and Fast", async ({ page, boards }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openBoard(page, boards, "Phone");
    const bar = page.getByTestId("ai-bar");
    const box = (await bar.boundingBox())!;
    const inner = await page.getByRole("application", { name: /Board canvas/ }).evaluate((el) => el.clientWidth);
    expect(Math.round(inner - box.width)).toBe(16);
    const chip = bar.getByTestId("ai-settings-chip");
    // innerText skips the hidden model name and separator.
    await expect.poll(() => chip.evaluate((el) => (el as HTMLElement).innerText.trim())).toBe("Fast");
    await expect(chip.getByText("Gemini 3.6 Flash")).toBeHidden();
  });

  test("⌘K and the dock's wand focus the AI bar", async ({ page, boards }) => {
    await openBoard(page, boards, "Goa focus");
    const input = page.getByTestId("ai-bar-input");
    await page.getByTestId("sketch-canvas-host").click({ position: { x: 400, y: 200 } });
    await page.keyboard.press("ControlOrMeta+k");
    await expect(input).toBeFocused();
    await page.getByTestId("sketch-canvas-host").click({ position: { x: 400, y: 200 } });
    await page.getByTestId("ai-focus-trigger").click();
    await expect(input).toBeFocused();
  });
});

/** One screenshot per bar state and Pip state, for the PR (run with E2E_SCREENS=1). */
test.describe("@screens", () => {
  test("AI bar and Pip states", async ({ page, boards }, info) => {
    test.skip(info.project.name === "mobile", "desktop shots");
    const dir = process.env.SCREENS_DIR ?? resolve(__dirname, "screens");
    const gemini = await mockGemini(page);
    await openBoard(page, boards, "Pip states");
    const panel = page.getByRole("application", { name: /Board canvas/ });
    const shot = (name: string) => panel.screenshot({ path: `${dir}/bar-${name}.png` });
    const bar = page.getByTestId("ai-bar");
    const pip = page.getByTestId("pip");

    await shot("empty");
    await bar.getByTestId("ai-bar-input").fill(PROMPT);
    await shot("typing");
    await bar.getByTestId("ai-generate").click();
    await expect(bar).toHaveAttribute("data-state", "key");
    await page.waitForTimeout(300);
    await shot("no-key");
    await bar.getByTestId("ai-key-input").fill("AIzaWrongKey");
    await bar.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("That key didn't work — check it and try again")).toBeVisible();
    await page.waitForTimeout(350);
    await shot("key-error");
    gemini.set({ kind: "ok", delayMs: 5000 });
    await bar.getByTestId("ai-key-input").fill(GOOD_KEY);
    await bar.getByRole("button", { name: "Save" }).click();
    await page.waitForTimeout(120);
    await shot("waking");
    await expect(pip).toHaveAttribute("data-pip-phase", "thinking");
    await page.waitForTimeout(900);
    await shot("thinking");
    await expect(pip).toHaveAttribute("data-pip-phase", "drawing", { timeout: 15_000 });
    await page.waitForTimeout(1500);
    await shot("generating");
    await bar.getByRole("button", { name: "Pause" }).click();
    await page.waitForTimeout(900);
    await shot("paused");
    await pip.click({ modifiers: ["Shift"] });
    await expect(pip).toHaveAttribute("data-pip-phase", "done");
    await page.waitForTimeout(350);
    await shot("done");
    await expect(page.getByTestId("ai-action-row")).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(400);
    await shot("action-row");

    await bar.getByTestId("ai-settings-chip").click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${dir}/bar-settings-popover.png` });
    await page.keyboard.press("Escape");

    gemini.set({ kind: "status", status: 400, body: '{"error":{"message":"API key not valid. API_KEY_INVALID"}}' });
    await send(page, "Another one");
    await expect(page.getByTestId("ai-bar-error")).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(300);
    await shot("error-key-refused");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("group", { name: "Board view" }).waitFor();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/bar-phone.png` });
  });
});
