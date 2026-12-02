import { describe, expect, it } from "vitest";
import {
  buildConnectorConstructionPath,
  sampleConnectorAtProgress,
} from "@/ai/connector-path";
import { layoutAndRouteWithElk, toGeometryCheckInputs } from "@/ai/elk-layout";
import { validateDiagramGeometry } from "@/ai/geometry-check";
import type { AIEdge, AINode } from "@/ai/schema";

async function assertZeroConnectorOverlap(nodes: AINode[], edges: AIEdge[]) {
  const elkOut = await layoutAndRouteWithElk(nodes, edges, "diagram", { x: 100, y: 100 });
  const { rects, routedEdges } = toGeometryCheckInputs(
    elkOut.nodes,
    edges,
    elkOut.edgeRoutes,
    elkOut.edgeLabels,
  );
  const res = validateDiagramGeometry(rects, routedEdges);
  const bad = res.violations.filter(
    (v) =>
      v.kind === "collinear_edge_overlap" ||
      v.kind === "duplicate_edge_path" ||
      v.kind === "arrowhead_collision" ||
      v.kind === "edge_intersects_obstacle" ||
      v.kind === "node_overlap",
  );
  expect(bad, `Unexpected connector/geometry violations: ${JSON.stringify(bad)}`).toEqual([]);
}

describe("Connector lane allocation & global overlap prevention", () => {
  it("separates parallel connectors between the same pair of nodes", async () => {
    const nodes: AINode[] = [
      { id: "a", label: "Producer", shape: "rectangle", layer: "application" },
      { id: "b", label: "Consumer", shape: "rectangle", layer: "worker" },
    ];
    const edges: AIEdge[] = [
      { id: "e1", from: "a", to: "b", label: "sync" },
      { id: "e2", from: "a", to: "b", label: "async" },
      { id: "e3", from: "a", to: "b", label: "retry" },
    ];
    await assertZeroConnectorOverlap(nodes, edges);
  });

  it("separates multiple incoming and outgoing edges without stacked arrowheads", async () => {
    const nodes: AINode[] = [
      { id: "c1", label: "Web", shape: "ellipse", layer: "client" },
      { id: "c2", label: "Mobile", shape: "ellipse", layer: "client" },
      { id: "c3", label: "CLI", shape: "ellipse", layer: "client" },
      { id: "gw", label: "API Gateway", shape: "rectangle", layer: "gateway" },
      { id: "s1", label: "Auth", shape: "rectangle", layer: "business" },
      { id: "s2", label: "Orders", shape: "rectangle", layer: "business" },
      { id: "s3", label: "Billing", shape: "rectangle", layer: "business" },
    ];
    const edges: AIEdge[] = [
      { from: "c1", to: "gw" },
      { from: "c2", to: "gw" },
      { from: "c3", to: "gw" },
      { from: "gw", to: "s1" },
      { from: "gw", to: "s2" },
      { from: "gw", to: "s3" },
    ];
    await assertZeroConnectorOverlap(nodes, edges);
  });

  it("handles shared database dependencies and long-distance dependencies cleanly", async () => {
    const nodes: AINode[] = [
      { id: "web", label: "Frontend", shape: "ellipse", layer: "client" },
      { id: "gw", label: "Gateway", shape: "rectangle", layer: "gateway" },
      { id: "api1", label: "User API", shape: "rectangle", layer: "application" },
      { id: "api2", label: "Order API", shape: "rectangle", layer: "application" },
      { id: "db", label: "Shared Postgres", shape: "rectangle", layer: "data" },
    ];
    const edges: AIEdge[] = [
      { from: "web", to: "gw" },
      { from: "gw", to: "api1" },
      { from: "gw", to: "api2" },
      { from: "api1", to: "db" },
      { from: "api2", to: "db" },
      { from: "web", to: "db", label: "read replica" },
    ];
    await assertZeroConnectorOverlap(nodes, edges);
  });

  it("validates a 36-node dense graph with zero collinear overlaps", async () => {
    const nodes: AINode[] = Array.from({ length: 36 }, (_, i) => ({
      id: `n${i}`,
      label: `Node ${i + 1}`,
      shape: "rectangle",
      layer: i < 4 ? "client" : i < 12 ? "gateway" : i < 26 ? "business" : "data",
    }));
    const edges: AIEdge[] = [];
    for (let i = 0; i < 35; i++) {
      edges.push({ from: `n${i}`, to: `n${i + 1}` });
      if (i + 5 < 36 && i % 4 === 0) edges.push({ from: `n${i}`, to: `n${i + 5}` });
    }
    await assertZeroConnectorOverlap(nodes, edges);
  });
});

describe("ConnectorConstructionPath cursor-to-endpoint synchronization", () => {
  const topologies = [
    {
      name: "straight vertical",
      points: [
        { x: 200, y: 100 },
        { x: 200, y: 260 },
      ],
    },
    {
      name: "straight horizontal",
      points: [
        { x: 100, y: 200 },
        { x: 340, y: 200 },
      ],
    },
    {
      name: "L-shaped",
      points: [
        { x: 120, y: 120 },
        { x: 120, y: 240 },
        { x: 320, y: 240 },
      ],
    },
    {
      name: "multi-bend orthogonal",
      points: [
        { x: 100, y: 100 },
        { x: 100, y: 180 },
        { x: 280, y: 180 },
        { x: 280, y: 310 },
        { x: 420, y: 310 },
      ],
    },
  ];

  for (const topo of topologies) {
    it(`keeps cursor tip synced with visible endpoint on ${topo.name} path`, () => {
      const path = buildConnectorConstructionPath(topo.points, "arrow");
      for (const p of [0.15, 0.35, 0.5, 0.75, 0.95]) {
        const frame = sampleConnectorAtProgress(path, p);
        expect(frame.showArrowhead).toBe(false);
        const lastRel = frame.relativePoints[frame.relativePoints.length - 1]!;
        const renderedEndX = path.sourcePoint.x + lastRel[0];
        const renderedEndY = path.sourcePoint.y + lastRel[1];
        expect(Math.hypot(renderedEndX - frame.tip.x, renderedEndY - frame.tip.y)).toBeLessThanOrEqual(1);
      }

      const done = sampleConnectorAtProgress(path, 1);
      expect(done.showArrowhead).toBe(true);
      expect(done.tip).toEqual(path.targetPoint);
    });
  }
});
