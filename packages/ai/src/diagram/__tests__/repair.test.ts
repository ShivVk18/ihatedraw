import { describe, expect, it } from "vitest";
import { DIAGRAM_KIND_SPECS } from "@sketchdoc/core/diagram";
import { DiagramParseError, clampText, normalizeKind, repairDiagram } from "../repair";

const n = (id: string, role: string, extra: Record<string, unknown> = {}) => ({ id, label: id.toUpperCase(), role, ...extra });

describe("repairDiagram", () => {
  it("reads kind aliases and falls back to flowchart", () => {
    expect(normalizeKind("SWOT")).toBe("matrix");
    expect(normalizeKind("fish-bone")).toBe("causeEffect");
    expect(normalizeKind("Mind Map")).toBe("mindMap");
    const { diagram, repairs } = repairDiagram({ kind: "banana", title: "T", nodes: [n("a", "step"), n("b", "step"), n("c", "step")], edges: [{ from: "a", to: "b" }] });
    expect(diagram.kind).toBe("flowchart");
    expect(repairs.join()).toContain("unknown");
  });

  it("forces the user's kind", () => {
    const { diagram } = repairDiagram({ kind: "flowchart", title: "T", nodes: [n("a", "step"), n("b", "step"), n("c", "step")], edges: [] }, { kind: "process" });
    expect(diagram.kind).toBe("process");
    expect(diagram.edges.map((e) => `${e.from}>${e.to}`)).toEqual(["a>b", "b>c"]);
  });

  it("drops unknown-end, self, duplicate edges and merges reverse edges", () => {
    const { diagram } = repairDiagram({
      kind: "architecture",
      title: "T",
      nodes: [n("a", "client"), n("b", "service"), n("c", "db"), n("d", "service"), n("e", "service")],
      edges: [
        { from: "a", to: "b" },
        { from: "a", to: "b" },
        { from: "b", to: "b" },
        { from: "b", to: "zzz" },
        { from: "b", to: "c" },
        { from: "c", to: "b" },
      ],
    });
    expect(diagram.edges).toEqual([
      { from: "a", to: "b", style: "normal" },
      { from: "b", to: "c", style: "bidirectional" },
    ]);
    expect(diagram.nodes.find((x) => x.id === "c")!.role).toBe("database");
  });

  it("maps unknown roles to the default, unknown groups to Other, and trims text", () => {
    const { diagram } = repairDiagram({
      kind: "architecture",
      title: "T",
      groups: [{ id: "g1", label: "Services" }],
      nodes: [
        n("a", "spaceship", { group: "g1", label: "A very long label with too many words in it" }),
        n("b", "service", { group: "nope", note: "x".repeat(100) }),
        n("c", "service", { group: "g1" }),
        n("d", "service", { group: "g1" }),
        n("e", "service", { group: "g1" }),
      ],
      edges: [{ from: "a", to: "b", label: "a label that is far too long" }],
    });
    const a = diagram.nodes.find((x) => x.id === "a")!;
    expect(a.role).toBe(DIAGRAM_KIND_SPECS.architecture.defaultRole);
    expect(a.label.split(" ").length).toBeLessThanOrEqual(4);
    expect(diagram.nodes.find((x) => x.id === "b")!.group).toBe("other");
    expect(diagram.groups.map((g) => g.label)).toContain("Other");
    expect(diagram.nodes.find((x) => x.id === "b")!.note!.length).toBeLessThanOrEqual(60);
    expect(diagram.edges[0]!.label!.length).toBeLessThanOrEqual(18);
  });

  it("caps edge labels per kind", () => {
    const nodes = Array.from({ length: 8 }, (_, i) => n(`s${i}`, "service"));
    const edges = nodes.slice(1).map((x, i) => ({ from: nodes[i]!.id, to: x.id, label: `l${i}` }));
    const { diagram } = repairDiagram({ kind: "architecture", title: "T", nodes, edges });
    expect(diagram.edges.filter((e) => e.label)).toHaveLength(5);
    const er = repairDiagram({ kind: "er", title: "T", nodes: nodes.map((x) => ({ ...x, role: "entity" })), edges });
    expect(er.diagram.edges.filter((e) => e.label)).toHaveLength(7);
  });

  it("makes a tree with one root and attaches orphans", () => {
    const { diagram, repairs } = repairDiagram({
      kind: "mindMap",
      title: "T",
      nodes: [n("root", "centre"), n("a", "idea"), n("b", "idea"), n("c", "idea"), n("orphan", "idea")],
      edges: [
        { from: "root", to: "a" },
        { from: "a", to: "b" },
        { from: "root", to: "c" },
        { from: "c", to: "b" },
      ],
    });
    expect(diagram.nodes[0]!.id).toBe("root");
    expect(diagram.nodes.find((x) => x.id === "a")!.role).toBe("branch");
    expect(diagram.edges.some((e) => e.from === "root" && e.to === "orphan")).toBe(true);
    expect(diagram.edges.some((e) => e.from === "c" && e.to === "b")).toBe(false);
    expect(repairs.join()).toContain("cross-links dropped");
  });

  it("rebuilds a cycle ring from step order and attaches satellites", () => {
    const { diagram } = repairDiagram({
      kind: "cycle",
      title: "Water cycle",
      nodes: [n("b", "step", { order: 1 }), n("a", "step", { order: 0 }), n("c", "step", { order: 2 }), n("sun", "input")],
      edges: [{ from: "a", to: "c" }],
    });
    expect(diagram.edges.filter((e) => ["a", "b", "c"].includes(e.to) && ["a", "b", "c"].includes(e.from)).map((e) => `${e.from}>${e.to}`)).toEqual(["a>b", "b>c", "c>a"]);
    expect(diagram.edges.some((e) => e.from === "sun")).toBe(true);
  });

  it("adds missing SWOT boxes", () => {
    const { diagram } = repairDiagram({ kind: "swot", title: "T", nodes: [n("s", "strength"), n("w", "weakness"), n("o", "opportunity")], edges: [] });
    expect(diagram.groups.map((g) => g.label)).toEqual(["Strengths", "Weaknesses", "Opportunities", "Threats"]);
    expect(diagram.nodes.find((x) => x.id === "o")!.group).toBe("opportunities");
  });

  it("adds a fishbone effect from the title", () => {
    const { diagram } = repairDiagram({ kind: "fishbone", title: "Late deliveries", groups: [{ id: "p", label: "People" }], nodes: [n("a", "cause", { group: "p" }), n("b", "cause", { group: "p" }), n("c", "cause", { group: "p" })], edges: [] });
    expect(diagram.nodes[0]).toMatchObject({ role: "effect", label: "Late deliveries" });
  });

  it("orders sequence messages", () => {
    const { diagram } = repairDiagram({
      kind: "sequence",
      title: "Login",
      nodes: [n("u", "actor"), n("app", "system"), n("db", "database")],
      edges: [
        { from: "app", to: "db", label: "find user", order: 2 },
        { from: "u", to: "app", label: "sign in", order: 1 },
      ],
    });
    expect(diagram.edges.map((e) => [e.label, e.order])).toEqual([
      ["sign in", 0],
      ["find user", 1],
    ]);
  });

  it("throws a model-readable error on bad JSON and too few nodes", () => {
    expect(() => repairDiagram("not json")).toThrow(DiagramParseError);
    try {
      repairDiagram({ kind: "flowchart", title: "T", nodes: [n("a", "step")], edges: [] });
    } catch (err) {
      expect((err as DiagramParseError).detail).toMatch(/at least/);
    }
  });

  it("accepts a fenced JSON string and string numbers", () => {
    const raw = "```json\n" + JSON.stringify({ kind: "process", title: "T", nodes: [n("a", "step", { order: "2" }), n("b", "step", { order: 1 }), n("c", "step", { order: 0 })] }) + "\n```";
    const { diagram } = repairDiagram(raw);
    expect(diagram.nodes.map((x) => x.id)).toEqual(["c", "b", "a"]);
  });

  it("clamps by characters, not bytes", () => {
    expect(clampText("प्रकाश संश्लेषण की प्रक्रिया बहुत रोचक है", 28, 4).split(" ").length).toBeLessThanOrEqual(4);
  });
});
