import { describe, expect, it } from "vitest";
import { checkGraph } from "../check";
import { layoutDiagram } from "../layout";
import { repairDiagram } from "../repair";
import type { DiagramGraph } from "../types";
import { loadFixtures } from "./fixtures";

const FIXTURES = loadFixtures();

describe("cross-field fixtures (§10 Wave 1)", () => {
  it("has one fixture per test-set prompt, plus Hindi", () => {
    expect(FIXTURES.length).toBeGreaterThanOrEqual(11);
  });

  describe.each(FIXTURES.map((f) => [f.name, f] as const))("%s", (_name, fx) => {
    const { diagram, repairs } = repairDiagram(fx.raw);
    let graph: DiagramGraph;

    it("is the right kind, with the field's terms", () => {
      expect(fx.expect.acceptedKinds).toContain(diagram.kind);
      expect(diagram.nodes.length).toBeGreaterThanOrEqual(fx.expect.minNodes);
      const text = [diagram.title, ...diagram.groups.map((g) => g.label), ...diagram.nodes.flatMap((n) => [n.label, n.note ?? "", ...(n.fields ?? [])]), ...diagram.edges.map((e) => e.label ?? "")]
        .join(" \n ")
        .toLowerCase();
      for (const term of fx.expect.requiredTerms) expect(text, term).toContain(term.toLowerCase());
      expect(repairs.filter((r) => r.includes("label shortened"))).toEqual([]);
    });

    it("lays out at the origin", async () => {
      graph = await layoutDiagram(diagram, { origin: { x: 500, y: 300 } });
      expect(graph.bounds.x).toBe(500);
      expect(graph.bounds.y).toBe(300);
      expect(graph.nodes).toHaveLength(diagram.nodes.length);
      expect(graph.edges).toHaveLength(diagram.edges.length);
      expect([...graph.drawOrder].sort()).toEqual(diagram.nodes.map((n) => n.id).sort());
    });

    it("passes every geometry check", () => {
      expect(checkGraph(graph).map((i) => `${i.rule}: ${i.message}`)).toEqual([]);
    });
  });
});
