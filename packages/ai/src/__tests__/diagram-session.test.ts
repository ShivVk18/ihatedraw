import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import { expandMoveSet, rerouteBoundArrows } from "@sketchdoc/canvas-kit/bindings";
import { DEFAULT_CONSTRUCTION_PREFS } from "../config";
import { DiagramDrawSession, DIAGRAM_STEP_MS } from "../diagram-session";
import { layoutDiagram } from "../layout";
import { renderDiagram, type RenderedDiagram } from "../render";
import { parseDiagramSpecLenient } from "../schema";

async function renderFixture(name: string): Promise<RenderedDiagram> {
  const spec = parseDiagramSpecLenient(readFileSync(join(__dirname, "fixtures", `${name}.json`), "utf8"));
  return renderDiagram(await layoutDiagram(spec, { x: 0, y: 0 }), "t");
}

describe("DiagramDrawSession", () => {
  // ELK's bundled worker uses timers: lay out first, then fake the clock.
  afterEach(() => vi.useRealTimers());

  function run(rendered: RenderedDiagram) {
    const upserts: CanvasElement[][] = [];
    const commits: CanvasElement[][] = [];
    const statuses: string[] = [];
    const session = new DiagramDrawSession(rendered, DEFAULT_CONSTRUCTION_PREFS, false, {
      onUpsert: (els) => upserts.push(els),
      onCommit: (els) => commits.push(els),
      onCursor: () => {},
      onStatus: (s) => statuses.push(s),
    });
    return { session, upserts, commits, statuses };
  }

  it("shows skeletons first, then groups → nodes → edges, then commits once", async () => {
    const rendered = await renderFixture("url-shortener");
    vi.useFakeTimers();
    const { session, upserts, commits, statuses } = run(rendered);
    session.start();
    expect(upserts[0]!.every((el) => el.customData?.role === "skeleton")).toBe(true);
    expect(upserts[0]).toHaveLength(rendered.nodes.length);

    await vi.advanceTimersByTimeAsync(DIAGRAM_STEP_MS * 200);
    expect(statuses.at(-1)).toBe("completed");
    expect(commits).toHaveLength(1);

    const roleSeq = upserts
      .slice(1)
      .flatMap((b) => b.filter((el) => !el.isDeleted).map((el) => String(el.customData?.role)))
      .filter((r) => r === "group" || r === "node" || r === "edge");
    const firstNode = roleSeq.indexOf("node");
    const firstEdge = roleSeq.indexOf("edge");
    expect(roleSeq.lastIndexOf("group")).toBeLessThan(firstNode);
    expect(roleSeq.lastIndexOf("node")).toBeLessThan(firstEdge);

    // Every skeleton is gone by the end.
    const deleted = new Set(upserts.flat().filter((el) => el.isDeleted).map((el) => el.id));
    for (const s of rendered.skeletons) expect(deleted.has(s.id)).toBe(true);
  });

  it("pauses, resumes and skips", async () => {
    const rendered = await renderFixture("blog-er");
    vi.useFakeTimers();
    const { session, upserts, commits, statuses } = run(rendered);
    session.start();
    await vi.advanceTimersByTimeAsync(DIAGRAM_STEP_MS * 2 + 5);
    session.pause();
    const count = upserts.length;
    await vi.advanceTimersByTimeAsync(DIAGRAM_STEP_MS * 20);
    expect(upserts.length).toBe(count);
    session.resume();
    await vi.advanceTimersByTimeAsync(DIAGRAM_STEP_MS + 5);
    expect(upserts.length).toBeGreaterThan(count);
    session.skip();
    expect(statuses.at(-1)).toBe("completed");
    expect(commits).toHaveLength(1);
    expect(session.getDrawnIds().length).toBe(rendered.elements.length);
  });
});

describe("bound arrows follow their cards", () => {
  it("re-routes an arrow when one bound card moves", async () => {
    const rendered = await renderFixture("url-shortener");
    const arrow = rendered.edges[0]!.arrow;
    const fromId = arrow.startBinding!.elementId;
    const els = rendered.elements.map((el) => (el.id === fromId ? { ...el, x: el.x - 40, y: el.y + 30 } : el));
    const moved = expandMoveSet(els, [fromId]);
    expect(moved.has(arrow.id)).toBe(false);
    const next = rerouteBoundArrows(els, moved);
    const a = next.find((el) => el.id === arrow.id)!;
    const card = next.find((el) => el.id === fromId)!;
    const start = { x: a.x + a.points![0]![0], y: a.y + a.points![0]![1] };
    const end = { x: a.x + a.points!.at(-1)![0], y: a.y + a.points!.at(-1)![1] };
    const fp = arrow.startBinding!.fixedPoint!;
    expect(start.x).toBeCloseTo(card.x + fp[0] * card.width, 0);
    expect(start.y).toBeCloseTo(card.y + fp[1] * card.height, 0);
    // The far end did not move.
    expect(end.x).toBe(arrow.x + arrow.points!.at(-1)![0]);
    expect(end.y).toBe(arrow.y + arrow.points!.at(-1)![1]);
    for (let i = 1; i < a.points!.length; i++) {
      const [x0, y0] = a.points![i - 1]!;
      const [x1, y1] = a.points![i]!;
      expect(x0 === x1 || y0 === y1).toBe(true);
    }
  });

  it("moves a group's members, their texts and internal arrows with it", async () => {
    const rendered = await renderFixture("url-shortener");
    const group = rendered.groups.find((g) => g.specId === "analytics")!.container;
    const moved = expandMoveSet(rendered.elements, [group.id]);
    const members = rendered.nodes.filter((n) => n.card.frameId === group.id);
    expect(members.length).toBeGreaterThan(0);
    for (const n of members) {
      expect(moved.has(n.card.id)).toBe(true);
      for (const t of n.texts) expect(moved.has(t.id)).toBe(true);
    }
    const internal = rendered.edges.filter(
      (e) => members.some((m) => m.card.id === e.arrow.startBinding?.elementId) &&
        members.some((m) => m.card.id === e.arrow.endBinding?.elementId),
    );
    expect(internal.length).toBeGreaterThan(0);
    for (const e of internal) expect(moved.has(e.arrow.id)).toBe(true);
  });
});
