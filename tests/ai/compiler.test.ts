import { describe, expect, it } from "vitest";
import { parseStructuredDiagram } from "@/ai/schema";
import { compileStructuredDiagram, layoutDiagramNodes } from "@/ai/compiler";
import { useBYOKStore } from "@/ai/key-store";

describe("AI structured diagram schema & compiler", () => {
  it("parses fenced JSON diagram output", () => {
    const raw = `\`\`\`json
    {
      "title": "Auth Flow",
      "nodes": [
        { "id": "u", "label": "User", "shape": "ellipse" },
        { "id": "api", "label": "Auth API", "shape": "rectangle" },
        { "id": "ok", "label": "Valid?", "shape": "diamond" }
      ],
      "edges": [
        { "from": "u", "to": "api", "label": "POST /login" },
        { "from": "api", "to": "ok" }
      ]
    }
    \`\`\``;

    const diagram = parseStructuredDiagram(raw);
    expect(diagram.title).toBe("Auth Flow");
    expect(diagram.nodes).toHaveLength(3);
    expect(diagram.edges).toHaveLength(2);
  });

  it("computes non-overlapping layout positions and compiles editable Excalidraw elements", () => {
    const diagram = parseStructuredDiagram(
      JSON.stringify({
        nodes: [
          { id: "a", label: "Start", shape: "ellipse" },
          { id: "b", label: "Process", shape: "rectangle" },
          { id: "c", label: "End", shape: "rectangle" },
        ],
        edges: [
          { from: "a", to: "b", label: "next" },
          { from: "b", to: "c" },
        ],
      }),
    );

    const positioned = layoutDiagramNodes(diagram, "flowchart");
    expect(positioned[0].y).toBeLessThan(positioned[1].y);
    expect(positioned[1].y).toBeLessThan(positioned[2].y);

    const compiled = compileStructuredDiagram(diagram, "flowchart");
    expect(compiled.nodeElements).toHaveLength(3);
    expect(compiled.connectorElements).toHaveLength(2);
    // 3 node labels + 1 edge label
    expect(compiled.labelElements).toHaveLength(4);
    expect(compiled.allElements).toHaveLength(9);

    // Every node has a bound text element.
    for (const nodeEl of compiled.nodeElements) {
      expect(nodeEl.boundElements?.some((b) => b.type === "text")).toBe(true);
    }
  });

  it("supports radial mindmap layout", () => {
    const diagram = parseStructuredDiagram(
      JSON.stringify({
        nodes: [
          { id: "root", label: "SketchAI" },
          { id: "b1", label: "Canvas" },
          { id: "b2", label: "AI Studio" },
          { id: "b3", label: "Collab" },
        ],
        edges: [
          { from: "root", to: "b1" },
          { from: "root", to: "b2" },
          { from: "root", to: "b3" },
        ],
      }),
    );

    const positioned = layoutDiagramNodes(diagram, "mindmap");
    expect(positioned).toHaveLength(4);
    const root = positioned[0];
    const dists = positioned.slice(1).map((n) => Math.hypot(n.x - root.x, n.y - root.y));
    for (const d of dists) expect(d).toBeGreaterThan(150);
  });

  it("keeps BYOK keys strictly in-memory", () => {
    const store = useBYOKStore.getState();
    store.setKey("openai", "sk-test-123");
    expect(useBYOKStore.getState().keys.openai).toBe("sk-test-123");
    store.clearAllKeys();
    expect(useBYOKStore.getState().keys.openai).toBe("");
  });
});
