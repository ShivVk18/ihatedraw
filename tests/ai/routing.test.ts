import { describe, expect, it } from "vitest";
import {
  computeBoundaryOrthogonalRoute,
  layoutAndRouteWithElk,
  toGeometryCheckInputs,
} from "@/ai/elk-layout";
import { validateDiagramGeometry } from "@/ai/geometry-check";
import type { AIEdge, AINode } from "@/ai/schema";

async function assertCleanGeometry(nodes: AINode[], edges: AIEdge[], mode: "diagram" | "flowchart" = "diagram") {
  const out = await layoutAndRouteWithElk(nodes, edges, mode);
  expect(out.nodes.size).toBe(nodes.length);
  expect(out.edgeRoutes.size).toBe(edges.length);

  const { rects, routedEdges } = toGeometryCheckInputs(out.nodes, edges, out.edgeRoutes);
  const check = validateDiagramGeometry(rects, routedEdges);
  expect(check.violations).toEqual([]);
  expect(check.valid).toBe(true);
}

describe("ELK orthogonal routing & geometry validation", () => {
  it("1. simple linear flowchart", async () => {
    await assertCleanGeometry(
      [
        { id: "a", label: "Start", shape: "ellipse" },
        { id: "b", label: "Validate", shape: "rectangle" },
        { id: "c", label: "Save", shape: "rectangle" },
        { id: "d", label: "Done", shape: "ellipse" },
      ],
      [
        { from: "a", to: "b" },
        { from: "b", to: "c" },
        { from: "c", to: "d" },
      ],
      "flowchart",
    );
  });

  it("2. one-to-many branching", async () => {
    await assertCleanGeometry(
      [
        { id: "hub", label: "Event Bus", shape: "rectangle" },
        { id: "w1", label: "Email Worker", shape: "rectangle" },
        { id: "w2", label: "Push Worker", shape: "rectangle" },
        { id: "w3", label: "Audit Log", shape: "rectangle" },
        { id: "w4", label: "Analytics", shape: "rectangle" },
      ],
      [
        { from: "hub", to: "w1" },
        { from: "hub", to: "w2" },
        { from: "hub", to: "w3" },
        { from: "hub", to: "w4" },
      ],
    );
  });

  it("3. many-to-one relationships", async () => {
    await assertCleanGeometry(
      [
        { id: "s1", label: "Web", shape: "rectangle" },
        { id: "s2", label: "iOS", shape: "rectangle" },
        { id: "s3", label: "Android", shape: "rectangle" },
        { id: "api", label: "API Gateway", shape: "rectangle" },
      ],
      [
        { from: "s1", to: "api" },
        { from: "s2", to: "api" },
        { from: "s3", to: "api" },
      ],
    );
  });

  it("4. shared dependencies (URL shortener architecture)", async () => {
    await assertCleanGeometry(
      [
        { id: "user", label: "User", shape: "ellipse" },
        { id: "lb", label: "Load Balancer", shape: "rectangle" },
        { id: "gw", label: "API Gateway", shape: "rectangle" },
        { id: "shorten", label: "Shorten Service", shape: "rectangle" },
        { id: "redirect", label: "Redirect Service", shape: "rectangle" },
        { id: "idgen", label: "ID Generator", shape: "rectangle" },
        { id: "redis", label: "Redis Cache", shape: "rectangle" },
        { id: "meta", label: "Metadata DB", shape: "rectangle" },
      ],
      [
        { from: "user", to: "lb" },
        { from: "lb", to: "gw" },
        { from: "gw", to: "shorten" },
        { from: "gw", to: "redirect" },
        { from: "shorten", to: "idgen" },
        { from: "shorten", to: "redis" },
        { from: "shorten", to: "meta" },
        { from: "redirect", to: "redis" },
      ],
    );
  });

  it("5. complex architecture with multiple branches", async () => {
    await assertCleanGeometry(
      [
        { id: "cdn", label: "CDN", shape: "rectangle" },
        { id: "waf", label: "WAF", shape: "rectangle" },
        { id: "auth", label: "Auth", shape: "rectangle" },
        { id: "orders", label: "Orders", shape: "rectangle" },
        { id: "billing", label: "Billing", shape: "rectangle" },
        { id: "pg", label: "Postgres", shape: "rectangle" },
        { id: "stripe", label: "Stripe", shape: "rectangle" },
        { id: "queue", label: "Queue", shape: "rectangle" },
        { id: "notify", label: "Notify", shape: "rectangle" },
      ],
      [
        { from: "cdn", to: "waf" },
        { from: "waf", to: "auth" },
        { from: "waf", to: "orders" },
        { from: "auth", to: "pg" },
        { from: "orders", to: "pg" },
        { from: "orders", to: "billing" },
        { from: "orders", to: "queue" },
        { from: "billing", to: "stripe" },
        { from: "queue", to: "notify" },
      ],
    );
  });

  it("6. cyclic graphs", async () => {
    await assertCleanGeometry(
      [
        { id: "draft", label: "Draft", shape: "rectangle" },
        { id: "review", label: "Review", shape: "diamond" },
        { id: "revise", label: "Revise", shape: "rectangle" },
        { id: "publish", label: "Publish", shape: "ellipse" },
      ],
      [
        { from: "draft", to: "review" },
        { from: "review", to: "revise" },
        { from: "revise", to: "review" },
        { from: "review", to: "publish" },
      ],
      "flowchart",
    );
  });

  it("7. large 40-node layered diagram", async () => {
    const nodes: AINode[] = Array.from({ length: 40 }, (_, i) => ({
      id: `n${i}`,
      label: `Service ${i}`,
      shape: "rectangle",
    }));
    const edges: AIEdge[] = [];
    for (let i = 0; i < 39; i++) {
      edges.push({ from: `n${Math.floor(i / 2)}`, to: `n${i + 1}` });
    }
    await assertCleanGeometry(nodes, edges);
  });

  it("never attaches provisional streaming routes to node centers", () => {
    const from = { id: "a", x: 100, y: 100, width: 160, height: 60 };
    const to = { id: "b", x: 100, y: 260, width: 160, height: 60 };
    const pts = computeBoundaryOrthogonalRoute(from, to, [from, to]);

    // Start must be on bottom boundary of `from` (y = 160), not center (y = 130)
    expect(pts[0].y).toBe(160);
    // End must be on top boundary of `to` (y = 260), not center (y = 290)
    expect(pts[pts.length - 1].y).toBe(260);
  });
});
