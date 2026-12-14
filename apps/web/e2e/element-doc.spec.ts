import type { Page } from "@playwright/test";
import { expect, seedProfile, test, type BoardFactory } from "./fixtures";

/** Selecting an element opens its page in the doc panel: why it is there, links, blocks. */

const shape = (id: string, type: string, x: number, y: number, w: number, h: number, extra: Record<string, unknown> = {}) => ({
  id, type, x, y, width: w, height: h, angle: 0, strokeColor: "#2F5BFF", backgroundColor: "#EEF1FF", fillStyle: "solid", strokeWidth: 1.5,
  strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: { type: 3 }, seed: 1, version: 1, versionNonce: 1,
  isDeleted: false, boundElements: null, updated: 1, link: null, locked: false, ...extra,
});
const label = (of: string, text: string, x: number, y: number) =>
  shape(`${of}_t`, "text", x, y, 140, 24, { text, originalText: text, fontSize: 16, fontFamily: 2, textAlign: "center", verticalAlign: "middle", containerId: of, strokeColor: "#16181D" });
const arrow = (id: string, from: string, to: string, x: number) =>
  shape(id, "arrow", x, 235, 70, 1, { points: [[0, 0], [70, 0]], startBinding: { elementId: from, fixedPoint: [1, 0.5] }, endBinding: { elementId: to, fixedPoint: [0, 0.5] }, endArrowhead: "arrow", roundness: null });

const BOARD = [
  shape("web", "rectangle", 110, 200, 160, 70), label("web", "Web app", 120, 222),
  shape("cache", "rectangle", 340, 200, 160, 70), label("cache", "Cache", 350, 222),
  shape("db", "rectangle", 570, 200, 160, 70), label("db", "Orders", 580, 222),
  arrow("a1", "web", "cache", 270), arrow("a2", "cache", "db", 500),
];

type El = { id: string; isDeleted?: boolean; customData?: { docNote?: string; docBlocks?: Array<{ type: string; text: string; checked?: boolean }> } };
const stored = async (page: Page, board: string, id: string) => {
  const scene = (await (await page.request.get(`/api/drawings/${board}`)).json()) as { sceneData: { elements: El[] } };
  return scene.sceneData.elements.find((e) => e.id === id);
};

async function open(page: Page, boards: BoardFactory) {
  await seedProfile(page, null, { useCase: "study" });
  const id = await boards.create("Shop", BOARD);
  await page.goto(`/d/${id}`);
  await expect(page.getByText("Notes · linked to canvas")).toBeVisible();
  return id;
}
/** Clicks the empty edge of a card (board coordinates; the view opens at 100%). */
async function select(page: Page, text: string) {
  const b = (await page.getByTestId("sketch-canvas-host").getByText(text, { exact: true }).boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

test.describe("element page", () => {
  test.skip(({ isMobile }) => isMobile, "canvas selection is checked on desktop");

  test("a click opens the page; links walk the board; back returns to the outline", async ({ page, boards }) => {
    await open(page, boards);
    await select(page, "Cache");
    const doc = page.getByTestId("element-doc");
    await expect(doc.getByRole("heading", { name: "Cache" })).toBeVisible();
    await expect(doc).toContainText("It links Web app to Orders.");
    await doc.getByRole("button", { name: "Orders" }).click();
    await expect(doc.getByRole("heading", { name: "Orders" })).toBeVisible();
    await expect(doc).toContainText("It follows from Cache.");
    await doc.getByRole("button", { name: "All notes" }).click();
    await expect(page.getByText("Notes · linked to canvas")).toBeVisible();
  });

  test("writing: shortcuts, / menu, lists and to-dos are saved and survive a reload", async ({ page, boards }) => {
    const id = await open(page, boards);
    await select(page, "Cache");
    const doc = page.getByTestId("element-doc");
    const why = doc.getByRole("textbox", { name: "Why it’s here" });
    await why.click();
    await page.keyboard.type("Keeps hot ");
    await page.waitForTimeout(600); // past the autosave pause: the trailing space must survive
    await page.keyboard.type("items close");
    await expect(why).toHaveValue("Keeps hot items close");

    await doc.getByRole("textbox", { name: "Text block" }).click();
    await page.keyboard.type("# Rules");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/to");
    await expect(page.getByRole("option", { name: /To-do/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("option", { name: /To-do/ })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Enter");
    await page.keyboard.type("Set a TTL");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Warm on deploy");
    await doc.getByRole("checkbox", { name: "Set a TTL" }).click();

    await expect.poll(async () => (await stored(page, id, "cache"))?.customData, { timeout: 10_000 }).toMatchObject({
      docNote: "Keeps hot items close",
      docBlocks: [{ type: "heading", text: "Rules" }, { type: "todo", text: "Set a TTL", checked: true }, { type: "todo", text: "Warm on deploy" }],
    });
    await page.reload();
    await expect(page.getByText("Keeps hot items close")).toBeVisible();
    await select(page, "Cache");
    await expect(doc.getByRole("checkbox", { name: "Set a TTL" })).toBeChecked();
  });

  test("block menu: every option works on a code block, and is saved", async ({ page, boards }) => {
    const id = await open(page, boards);
    await select(page, "Cache");
    const doc = page.getByTestId("element-doc");
    await doc.getByRole("textbox", { name: "Text block" }).click();
    await page.keyboard.type("```");
    await page.keyboard.type("first");
    await page.keyboard.press("ControlOrMeta+Enter");
    await page.keyboard.type("second");
    const block = (text: string) => doc.locator("[data-block]", { hasText: text });
    const pick = async (text: string, item: string) => {
      await block(text).hover();
      await block(text).getByRole("button", { name: "Block options" }).click();
      await page.getByRole("menuitem", { name: item, exact: true }).click();
      await expect(page.getByRole("menu")).toHaveCount(0);
    };
    const saved = () =>
      expect.poll(async () => (await stored(page, id, "cache"))?.customData?.docBlocks?.map((b) => `${b.type}:${b.text}`), { timeout: 10_000 });

    for (const [item, type] of [["Heading", "heading"], ["Bullet list", "bullet"], ["To-do", "todo"], ["Quote", "quote"], ["Code", "code"], ["Text", "text"]] as const) {
      await pick("first", item);
      await expect(block("first")).toHaveAttribute("data-type", type);
      // Typing carries on in the same block.
      await expect(block("first").getByRole("textbox")).toBeFocused();
    }
    await pick("first", "Heading");
    await saved().toEqual(["heading:first", "text:second"]);
    await pick("first", "Move down");
    await saved().toEqual(["text:second", "heading:first"]);
    await pick("first", "Move up");
    await saved().toEqual(["heading:first", "text:second"]);
    await pick("second", "Delete");
    await saved().toEqual(["heading:first"]);
    await pick("first", "Delete");
    await saved().toEqual(undefined);
  });

  test("blocks are dragged into place by their left margin, with no handle icon", async ({ page, boards }) => {
    const id = await open(page, boards);
    await select(page, "Cache");
    const doc = page.getByTestId("element-doc");
    await doc.getByRole("textbox", { name: "Text block" }).click();
    await page.keyboard.type("- one");
    for (const text of ["two", "three"]) {
      await page.keyboard.press("Enter");
      await page.keyboard.type(text);
    }
    const block = (text: string) => doc.locator("[data-block]", { hasText: text });
    const grip = (text: string) => block(text).getByRole("button", { name: "Block options" });
    const order = () => doc.locator("[data-block] textarea").evaluateAll((n) => n.map((x) => (x as HTMLTextAreaElement).value));
    const drag = async (text: string, over: string, edge: "top" | "bottom") => {
      // By the bullet itself.
      const from = (await grip(text).boundingBox())!;
      const to = (await block(over).boundingBox())!;
      await page.mouse.move(from.x + from.width - 8, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + 20, edge === "top" ? to.y + 3 : to.y + to.height - 3, { steps: 8 });
    };
    await expect(grip("one").locator("svg")).toHaveCount(0);

    await drag("three", "one", "top");
    await expect(doc.getByTestId("drop-line")).toBeVisible();
    await page.mouse.up();
    await expect(page.getByRole("menu")).toHaveCount(0);
    expect(await order()).toEqual(["three", "one", "two"]);
    await expect.poll(async () => (await stored(page, id, "cache"))?.customData?.docBlocks?.map((b) => b.text), { timeout: 10_000 }).toEqual(["three", "one", "two"]);

    await drag("three", "two", "bottom");
    await page.mouse.up();
    expect(await order()).toEqual(["one", "two", "three"]);

    // Escape puts it back and leaves the page open.
    await drag("one", "three", "bottom");
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect(await order()).toEqual(["one", "two", "three"]);
    await expect(doc).toBeVisible();

    // A plain click still opens the options; closing them returns to the text.
    await grip("two").click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(block("two").getByRole("textbox")).toBeFocused();
  });

  test("the block types are always in view: they add, change and toggle blocks", async ({ page, boards }) => {
    const id = await open(page, boards);
    await select(page, "Cache");
    const doc = page.getByTestId("element-doc");
    const type = (name: string) => doc.getByRole("toolbar", { name: "Block type" }).getByRole("button", { name, exact: true });
    const blocks = () => doc.locator("[data-block]").evaluateAll((n) => n.map((x) => `${(x as HTMLElement).dataset.type}:${x.querySelector("textarea")?.value ?? ""}`));
    // Nothing is selected in the page yet: the choice starts the first block.
    await type("Bullet list").click();
    await page.keyboard.type("one");
    await expect(type("Bullet list")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Enter");
    // "/" also works in an empty bullet.
    await page.keyboard.type("/to-do");
    await page.keyboard.press("Enter");
    await page.keyboard.type("two");
    expect(await blocks()).toEqual(["bullet:one", "todo:two"]);
    await type("Quote").click();
    await page.keyboard.type("!");
    expect(await blocks()).toEqual(["bullet:one", "quote:two!"]);
    await type("Quote").click();
    expect(await blocks()).toEqual(["bullet:one", "text:two!"]);
    await type("Divider").click();
    await page.keyboard.type("after");
    expect(await blocks()).toEqual(["bullet:one", "text:two!", "divider:", "text:after"]);
    // The empty page below is for writing too, and does not pile up empty lines.
    await doc.getByTestId("write-below").click();
    await doc.getByTestId("write-below").click();
    await page.keyboard.type("end");
    const all = ["bullet:one", "text:two!", "divider:", "text:after", "text:end"];
    expect(await blocks()).toEqual(all);
    await expect.poll(async () => (await stored(page, id, "cache"))?.customData?.docBlocks?.map((b) => `${b.type}:${b.text}`), { timeout: 10_000 }).toEqual(all);
  });

  for (const how of ["block menu", "/ menu"] as const) {
    test(`${how} on an empty page: the choice stays while you think what to write`, async ({ page, boards }) => {
      const id = await open(page, boards);
      await select(page, "Cache");
      const doc = page.getByTestId("element-doc");
      const block = doc.locator("[data-block]");
      await block.getByRole("textbox").click();
      for (const [item, type] of [["To-do", "todo"], ["Heading", "heading"]] as const) {
        if (how === "block menu") {
          await block.getByRole("button", { name: "Block options" }).click();
          await page.getByRole("menuitem", { name: item, exact: true }).click();
        } else if (type === "heading") {
          await page.keyboard.type("/head");
          await page.keyboard.press("Enter");
        } else continue;
        await page.waitForTimeout(1200); // past the autosave pause
        await expect(block).toHaveAttribute("data-type", type);
        await expect(block.getByRole("textbox")).toBeFocused();
      }
      await page.keyboard.type("Rules");
      await expect.poll(async () => (await stored(page, id, "cache"))?.customData?.docBlocks, { timeout: 10_000 }).toMatchObject([{ type: "heading", text: "Rules" }]);
    });
  }

  test("clicking another card mid-word keeps the text on the right card", async ({ page, boards }) => {
    const id = await open(page, boards);
    await select(page, "Cache");
    const why = page.getByTestId("element-doc").getByRole("textbox", { name: "Why it’s here" });
    await why.click();
    await page.keyboard.type("Half a thou");
    await select(page, "Orders");
    await expect(page.getByTestId("element-doc").getByRole("heading", { name: "Orders" })).toBeVisible();
    await expect(why).toHaveValue("");
    await expect.poll(async () => (await stored(page, id, "cache"))?.customData?.docNote, { timeout: 10_000 }).toBe("Half a thou");
    expect((await stored(page, id, "db"))?.customData?.docNote).toBeUndefined();
  });

  test("keys in the page never reach the canvas", async ({ page, boards }) => {
    await open(page, boards);
    await select(page, "Cache");
    const doc = page.getByTestId("element-doc");
    const canvas = page.getByTestId("sketch-canvas-host");
    await doc.getByRole("heading", { name: "Cache" }).click();
    for (const key of ["Backspace", "Delete", "r", "ArrowLeft"]) await page.keyboard.press(key);
    await doc.getByRole("textbox", { name: "Text block" }).click();
    await page.keyboard.press("Backspace");
    await expect(canvas.getByText("Cache", { exact: true })).toBeVisible();
    await expect(page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Box" })).toHaveAttribute("aria-pressed", "false");
    // Escape leaves the field, then the page.
    await page.keyboard.press("Escape");
    await expect(doc).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(doc).toHaveCount(0);
  });

  test("from the Canvas view, Why? opens the page beside it", async ({ page, boards }) => {
    await open(page, boards);
    await page.getByRole("group", { name: "Board view" }).getByRole("button", { name: "Canvas" }).click();
    await select(page, "Cache");
    await page.getByRole("button", { name: "Why?" }).click();
    await expect(page.getByTestId("element-doc").getByRole("heading", { name: "Cache" })).toBeInViewport();
  });

  test("Write with AI shows the reason while it is being written", async ({ page, boards }) => {
    await page.route(/generativelanguage\.googleapis\.com\/v1beta\/models\?/, (r) => r.fulfill({ status: 200, json: { models: [{ name: "m" }] } }));
    // A slow answer: the reason at once, the rest only when the test says so.
    await page.addInitScript(() => {
      const real = window.fetch;
      window.fetch = async (input, init) => {
        if (!String(input).includes(":streamGenerateContent")) return real(input, init);
        const chunk = (text: string) => new TextEncoder().encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`);
        return new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(chunk('{"why":"It saves trips'));
              window.addEventListener("finish-answer", () => {
                c.enqueue(chunk(' to the database.","points":["Reads hit it first."]}'));
                c.close();
              });
            },
          }),
        );
      };
    });
    await open(page, boards);
    await select(page, "Cache");
    const doc = page.getByTestId("element-doc");
    await doc.getByRole("button", { name: "Write with AI" }).click();
    await page.getByTestId("ai-key-input").fill("AIzaE2eGoodKey");
    await page.getByTestId("ai-bar").getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("ai-key-input")).toHaveCount(0);
    await doc.getByRole("button", { name: "Write with AI" }).click();
    const why = doc.getByRole("textbox", { name: "Why it’s here" });
    await expect(why).toHaveAttribute("placeholder", "It saves trips");
    await expect(doc.getByRole("button", { name: "Writing…" })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("finish-answer")));
    await expect(why).toHaveValue("It saves trips to the database.");
    await expect(doc.getByRole("textbox", { name: "Bullet list block" })).toHaveValue("Reads hit it first.");
  });

  test("Write with AI fills an empty page, and never replaces what you typed meanwhile", async ({ page, boards }) => {
    const prompts: string[] = [];
    await page.route(/generativelanguage\.googleapis\.com\/v1beta\/models\?/, (r) => r.fulfill({ status: 200, json: { models: [{ name: "m" }] } }));
    await page.route(/flash-lite:streamGenerateContent/, async (r) => {
      prompts.push(r.request().postData() ?? "");
      await new Promise((ok) => setTimeout(ok, 900));
      const text = JSON.stringify({ why: "It saves trips to the database.", points: ["Reads hit it first.", "Writes clear it."] });
      await r.fulfill({ status: 200, contentType: "text/event-stream", body: `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\r\n\r\n` });
    });
    await open(page, boards);
    await select(page, "Cache");
    const doc = page.getByTestId("element-doc");
    const write = doc.getByRole("button", { name: "Write with AI" });
    await write.click(); // no key yet: the AI bar asks for one
    expect(prompts).toHaveLength(0);
    await page.getByTestId("ai-key-input").fill("AIzaE2eGoodKey");
    await page.getByTestId("ai-bar").getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("ai-key-input")).toHaveCount(0);

    await write.click();
    await expect(doc.getByRole("textbox", { name: "Why it’s here" })).toHaveValue("It saves trips to the database.");
    await expect(doc.getByRole("textbox", { name: "Bullet list block" })).toHaveCount(2);
    expect(prompts[0]).toContain("Web app");

    await select(page, "Orders");
    await write.click();
    await doc.getByRole("textbox", { name: "Why it’s here" }).fill("My own reason");
    await expect.poll(() => prompts.length).toBe(2);
    await page.waitForTimeout(1300);
    await expect(doc.getByRole("textbox", { name: "Why it’s here" })).toHaveValue("My own reason");
  });
});
