import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDraft } from "../draft";
import { generateDiagram } from "../generate";
import { layoutDiagram, placeDiagram } from "../layout";
import { toCanvasElements } from "../render";
import { readPartialDiagram, repairDiagram, type PartialDiagram } from "../repair";
import type { ModelTransport } from "../transport";
import type { DiagramGraph } from "../types";
import { createMockCanvasPort } from "./canvas-port.mock";
import { loadFixtures } from "./fixtures";

const fixtures = loadFixtures();
const shortener = fixtures.find((f) => f.name === "url-shortener")!.raw;
const asText = (raw: unknown) => (typeof raw === "string" ? raw : JSON.stringify(raw));

describe("readPartialDiagram", () => {
  it.each(fixtures.map((f) => [f.name, asText(f.raw)]))("%s: nodes only ever grow, and match the final ids and labels", (_name, text) => {
    const final = new Map(repairDiagram(text).diagram.nodes.map((n) => [n.id, n.label]));
    let last: string[] = [];
    for (let i = 1; i <= text.length; i += 3) {
      const ids = readPartialDiagram(text.slice(0, i))?.nodes.map((n) => n.id) ?? [];
      expect(ids.slice(0, last.length)).toEqual(last);
      last = ids;
    }
    const all = readPartialDiagram(text)!;
    expect(all.nodes.length).toBeGreaterThan(2);
    for (const n of all.nodes) expect(final.get(n.id)).toBe(n.label);
  });

  it("waits for a node to be complete, and is not fooled by brackets in text", () => {
    const head = '```json\n{"kind":"flowchart","title":"a ] } \\" b","nodes":[{"id":"a","label":"x } ]"';
    expect(readPartialDiagram(head)).toBeNull();
    expect(readPartialDiagram(head + ',"role":"step"}')!.nodes).toMatchObject([{ id: "a", label: "x } ]" }]);
    expect(readPartialDiagram("not json")).toBeNull();
  });
});

describe("generateDiagram onPartial", () => {
  it("reports nodes as they arrive and starts over when another model takes over", async () => {
    const text = asText(shortener);
    const transport: ModelTransport = async (req) => {
      const cut = text.indexOf("}", text.indexOf('"nodes"')) + 1;
      req.onText!(text.slice(0, cut));
      req.onText!(text.slice(0, cut + 1));
      req.onText!(text.slice(0, 10)); // the next model begins
      req.onText!(text.slice(0, cut));
      req.onText!(text);
      return { text, model: "m" };
    };
    const seen: number[] = [];
    const { diagram } = await generateDiagram("x", { mode: "tech", level: "college", language: "en" } as never, { transport, onPartial: (p) => seen.push(p.nodes.length) });
    expect(seen).toEqual([1, 1, diagram.nodes.length]);
  });
});

describe("createDraft", () => {
  const full = readPartialDiagram(asText(shortener))!;
  const first = (n: number): PartialDiagram => ({ ...full, nodes: full.nodes.slice(0, n) });
  let graph: DiagramGraph;
  const render = (port: ReturnType<typeof createMockCanvasPort>["port"], draft: ReturnType<typeof createDraft>) =>
    toCanvasElements(placeDiagram(graph, draft.sceneWithoutDraft(), port.getViewport()));
  const cardIds = (scene: Map<string, { id: string; customData?: Record<string, unknown> }>) => [...scene.values()].filter((e) => e.customData?.role === "node").map((e) => e.customData!.specId);

  beforeEach(async () => {
    graph = await layoutDiagram(repairDiagram(shortener).diagram); // ELK needs real timers
    vi.useFakeTimers();
  });
  afterEach(() => void vi.useRealTimers());

  it("draws each card as it arrives, without overlaps, and nothing is committed yet", async () => {
    const { port, scene, commits } = createMockCanvasPort();
    const onFirstCard = vi.fn();
    const draft = createDraft(port, { onFirstCard });
    draft.update(first(1));
    expect(draft.drawn).toBe(1);
    expect(onFirstCard).toHaveBeenCalledTimes(1);
    draft.update(full);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(cardIds(scene)).toEqual(full.nodes.map((n) => n.id));
    const boxes = [...scene.values()].filter((e) => e.customData?.role === "node");
    for (const a of boxes)
      for (const b of boxes) if (a !== b) expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
    expect(commits).toHaveLength(0);
  });

  it("glides into the final layout and commits it as one step", async () => {
    const { port, scene, commits } = createMockCanvasPort();
    const draft = createDraft(port);
    draft.update(full);
    await vi.advanceTimersByTimeAsync(5_000);
    const rendered = render(port, draft);
    const done = draft.settle(rendered);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await done).toMatchObject({ status: "completed" });
    expect(commits).toHaveLength(1);
    expect(new Set(scene.keys())).toEqual(new Set(rendered.elements.map((e) => e.id)));
    for (const el of rendered.elements) expect(scene.get(el.id)).toMatchObject({ x: el.x, y: el.y });
    // Cards sit above their group boxes.
    const order = [...scene.values()].map((e) => e.customData?.role);
    expect(order.lastIndexOf("group")).toBeGreaterThanOrEqual(0);
    expect(order.lastIndexOf("group")).toBeLessThan(order.indexOf("node"));
  });

  it("starts over when the model does", async () => {
    const { port, scene } = createMockCanvasPort();
    const draft = createDraft(port);
    draft.update(first(3));
    await vi.advanceTimersByTimeAsync(1_000);
    draft.update({ ...full, nodes: [{ id: "other", label: "Other", role: "service" }] });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(cardIds(scene)).toEqual(["other"]);
  });

  it("pause holds cards and the finish; resume and skip carry on", async () => {
    const { port, commits } = createMockCanvasPort();
    const draft = createDraft(port);
    draft.update(full);
    draft.pause();
    const done = draft.settle(render(port, draft));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(draft.drawn).toBe(1);
    expect(commits).toHaveLength(0);
    draft.resume();
    await vi.advanceTimersByTimeAsync(150);
    expect(draft.drawn).toBeGreaterThan(1);
    draft.skip();
    expect((await done).status).toBe("completed");
    expect(commits).toHaveLength(1);
  });

  it("cancel keeps the drawn cards as one step; discard leaves nothing", async () => {
    const a = createMockCanvasPort();
    const kept = createDraft(a.port);
    kept.update(first(2));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(kept.cancel().length).toBe(a.scene.size);
    expect(cardIds(a.scene)).toHaveLength(2);
    expect(a.commits).toHaveLength(1);

    const b = createMockCanvasPort();
    const gone = createDraft(b.port);
    gone.update(first(2));
    gone.discard();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(b.scene.size).toBe(0);
    expect(b.commits).toHaveLength(0);
  });
});
