import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { animateInsert, prepareReplay } from "../insert";
import { layoutDiagram } from "../layout";
import { toCanvasElements, type RenderedDiagram } from "../render";
import { repairDiagram } from "../repair";
import { createMockCanvasPort } from "./canvas-port.mock";
import { loadFixtures } from "./fixtures";

let rendered: RenderedDiagram;
beforeEach(async () => {
  const fx = loadFixtures().find((f) => f.name === "url-shortener")!;
  rendered = toCanvasElements(await layoutDiagram(repairDiagram(fx.raw).diagram), undefined, { diagramId: "d1", agentRunId: "run1" });
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("animateInsert", () => {
  it("shows skeletons and fits once, draws groups → cards → edges, then commits once", async () => {
    const { port, log, commits, scene, presence } = createMockCanvasPort();
    const firstCard = vi.fn();
    const session = animateInsert(port, rendered, { onFirstCard: firstCard });
    expect(log[0]!.op).toBe("upsert");
    expect(log[0]!.ids).toEqual(rendered.skeletons.map((s) => s.id));
    expect(log[1]).toMatchObject({ op: "scroll", fit: true });
    await vi.runAllTimersAsync();
    const res = await session.done;
    expect(res.status).toBe("completed");
    expect(commits).toHaveLength(1);
    expect(commits[0]!.label).toBe("AI diagram");
    expect(new Set(commits[0]!.ids)).toEqual(new Set(rendered.elements.map((e) => e.id)));
    expect([...scene.keys()].some((id) => id.startsWith("ai_skel"))).toBe(false);
    expect(log.at(-1)).toMatchObject({ op: "scroll", fit: true });
    expect(firstCard).toHaveBeenCalledTimes(1);
    expect(presence.at(-1)).toBeNull();
    const kinds = rendered.steps.map((s) => s.kind);
    expect(kinds.indexOf("node")).toBeGreaterThan(kinds.lastIndexOf("group"));
    expect(kinds.indexOf("edge")).toBeGreaterThan(kinds.lastIndexOf("node"));
  });

  it("draws cards about 80 ms apart", async () => {
    const { port, log } = createMockCanvasPort();
    animateInsert(port, rendered);
    const upserts = () => log.filter((l) => l.op === "upsert").length;
    expect(upserts()).toBe(1);
    await vi.advanceTimersByTimeAsync(80);
    expect(upserts()).toBe(2);
    await vi.advanceTimersByTimeAsync(80);
    expect(upserts()).toBe(3);
  });

  it("pauses, resumes and skips", async () => {
    const { port, log, commits } = createMockCanvasPort();
    const s = animateInsert(port, rendered);
    await vi.advanceTimersByTimeAsync(200);
    s.pause();
    const n = log.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(log.length).toBe(n);
    expect(s.status).toBe("paused");
    s.resume();
    await vi.advanceTimersByTimeAsync(80);
    expect(log.length).toBeGreaterThan(n);
    s.skip();
    expect((await s.done).status).toBe("completed");
    expect(commits).toHaveLength(1);
  });

  it("cancel keeps what was drawn as one step and removes placeholders", async () => {
    const { port, commits, scene } = createMockCanvasPort();
    const s = animateInsert(port, rendered);
    await vi.advanceTimersByTimeAsync(400);
    s.cancel();
    const res = await s.done;
    expect(res.status).toBe("cancelled");
    expect(commits).toHaveLength(1);
    expect(res.ids.length).toBeGreaterThan(0);
    expect(res.ids.length).toBeLessThan(rendered.elements.length);
    expect([...scene.keys()].some((id) => id.startsWith("ai_skel"))).toBe(false);
  });

  it("follows the camera only when a card leaves the viewport", async () => {
    const tiny = createMockCanvasPort({ x: 0, y: 0, width: 10, height: 10, zoom: 1 });
    animateInsert(tiny.port, rendered);
    await vi.runAllTimersAsync();
    expect(tiny.log.filter((l) => l.op === "scroll" && !l.fit).length).toBeGreaterThan(0);
    const wide = createMockCanvasPort({ x: -5000, y: -5000, width: 20000, height: 20000, zoom: 1 });
    animateInsert(wide.port, rendered);
    await vi.runAllTimersAsync();
    expect(wide.log.filter((l) => l.op === "scroll" && !l.fit)).toHaveLength(0);
  });

  it("emits card start/done for every card in order, and pause/resume", async () => {
    const { port } = createMockCanvasPort();
    const seen: string[] = [];
    const total = rendered.steps.filter((st) => st.kind === "node").length;
    const s = animateInsert(port, rendered, {
      events: {
        onCardStart: (id, rect, p) => {
          expect(rect.width).toBeGreaterThan(0);
          expect(p.total).toBe(total);
          seen.push(`start:${p.index}`);
        },
        onCardDone: (_id, p) => seen.push(`done:${p.index}`),
        onPause: () => seen.push("pause"),
        onResume: () => seen.push("resume"),
      },
    });
    await vi.advanceTimersByTimeAsync(200);
    s.pause();
    s.resume();
    await vi.runAllTimersAsync();
    await s.done;
    const starts = seen.filter((e) => e.startsWith("start:"));
    const dones = seen.filter((e) => e.startsWith("done:"));
    expect(starts).toHaveLength(total);
    expect(dones).toHaveLength(total);
    // Every card is closed before the next one opens.
    for (let i = 1; i <= total; i++) expect(seen.indexOf(`done:${i}`)).toBeLessThan(i < total ? seen.indexOf(`start:${i + 1}`) : Infinity);
    expect(seen).toContain("pause");
    expect(seen.indexOf("resume")).toBeGreaterThan(seen.indexOf("pause"));
  });

  it("instant mode commits at once and fits", async () => {
    const { port, log } = createMockCanvasPort();
    const s = animateInsert(port, rendered, { instant: true, undoLabel: "Krebs" });
    await vi.runAllTimersAsync();
    expect((await s.done).status).toBe("completed");
    expect(log.map((l) => l.op)).toEqual(["commit", "scroll"]);
    expect(log[0]!.label).toBe("Krebs");
  });

  it("prepares a replay above the scene's versions", () => {
    const scene = rendered.elements.map((e) => ({ ...e, version: 9, isDeleted: true }));
    const replay = prepareReplay(rendered, scene);
    expect(replay.elements.every((e) => e.version === 11 && !e.isDeleted)).toBe(true);
  });
});
