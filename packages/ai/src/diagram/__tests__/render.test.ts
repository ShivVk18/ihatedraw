import { describe, expect, it } from "vitest";
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import { DEFAULT_CANVAS_THEME } from "@sketchdoc/core/canvas-theme";
import { inside } from "../geometry";
import { layoutDiagram, placeDiagram } from "../layout";
import { toCanvasElements } from "../render";
import { repairDiagram } from "../repair";
import { loadFixtures } from "./fixtures";

const onBorder = (x: number, y: number, b: CanvasElement, tol = 1.5) => {
  const inX = x >= b.x - tol && x <= b.x + b.width + tol;
  const inY = y >= b.y - tol && y <= b.y + b.height + tol;
  return ((Math.abs(x - b.x) <= tol || Math.abs(x - b.x - b.width) <= tol) && inY) || ((Math.abs(y - b.y) <= tol || Math.abs(y - b.y - b.height) <= tol) && inX);
};

describe.each(loadFixtures().map((f) => [f.name, f] as const))("render %s", (_name, fx) => {
  it("emits bound arrows, framed members, agent metadata and readable text", async () => {
    const graph = await layoutDiagram(repairDiagram(fx.raw).diagram);
    const r = toCanvasElements(graph, DEFAULT_CANVAS_THEME, { diagramId: "t", agentRunId: "run1" });
    const byId = new Map(r.elements.map((el) => [el.id, el]));
    expect(byId.size).toBe(r.elements.length);

    for (const el of [...r.elements, ...r.skeletons]) {
      expect(el.customData).toMatchObject({ createdBy: "agent", agentRunId: "run1", diagramId: "t" });
      expect(el.roughness).toBe(0);
      if (el.type === "text") {
        expect(el.fontFamily === 2 || el.fontFamily === 3).toBe(true);
        expect(el.fontSize!).toBeGreaterThanOrEqual(11);
      }
    }
    const semantic = r.elements.filter((el) => el.customData?.role === "edge");
    expect(semantic).toHaveLength(graph.edges.length);
    for (const a of semantic) {
      const s = byId.get(a.startBinding!.elementId)!;
      const e = byId.get(a.endBinding!.elementId)!;
      expect(s.boundElements?.some((b) => b.id === a.id)).toBe(true);
      expect(e.boundElements?.some((b) => b.id === a.id)).toBe(true);
      const p0 = a.points![0]!;
      const p1 = a.points![a.points!.length - 1]!;
      expect(onBorder(a.x + p0[0], a.y + p0[1], s)).toBe(true);
      expect(onBorder(a.x + p1[0], a.y + p1[1], e)).toBe(true);
    }
    for (const el of r.elements) {
      if (!el.frameId || el.type === "arrow") continue;
      expect(inside(el, byId.get(el.frameId)!)).toBe(true);
    }
    // Every element appears in exactly one step; every card replaces its skeleton.
    const stepped = r.steps.flatMap((s) => s.elementIds);
    expect(new Set(stepped).size).toBe(stepped.length);
    expect(new Set(stepped)).toEqual(new Set(r.elements.map((e) => e.id)));
    expect(r.steps.flatMap((s) => s.replaces).sort()).toEqual(r.skeletons.map((s) => s.id).sort());
    // Card labels: the role tag is always printed (colour is never the only signal).
    expect(r.elements.filter((el) => el.customData?.role === "tag")).toHaveLength(graph.nodes.length);
  });
});

describe("placeDiagram", () => {
  it("goes beside existing content, never on top", async () => {
    const graph = await layoutDiagram(repairDiagram(loadFixtures()[0]!.raw).diagram);
    const existing = toCanvasElements(graph).elements;
    const placed = placeDiagram(graph, existing);
    const maxRight = Math.max(...existing.map((e) => e.x + e.width));
    expect(placed.bounds.x).toBeGreaterThanOrEqual(maxRight + 100);
    const empty = placeDiagram(graph, [], { x: 1000, y: 1000, width: 4000, height: 3000 });
    expect(empty.bounds.x).toBeGreaterThanOrEqual(1000);
  });
});
