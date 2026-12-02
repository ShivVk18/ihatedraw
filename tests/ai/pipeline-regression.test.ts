import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { CanvasCommandExecutor } from "@/ai/commands/executor";
import { DEFAULT_CONSTRUCTION_PREFS } from "@/ai/construction-prefs";
import { createDiagramId, findAvailableDiagramOrigin } from "@/ai/diagram-placement";
import {
  edgeKey,
  layoutAndRouteWithElk,
  toGeometryCheckInputs,
  type ElkLayoutOutput,
} from "@/ai/elk-layout";
import {
  placeEdgeLabelSafely,
  validateDiagramGeometry,
  type RectBox,
  type TextBoundingBox,
} from "@/ai/geometry-check";
import { validateAndNormalizeGraph } from "@/ai/graph-validator";
import { aiNodeSchema, type AIEdge, type AIGroup, type AINode } from "@/ai/schema";
import { StreamingConstructionSession } from "@/ai/streaming-session";
import { measureEdgeLabelSize, measureNodeGeometry } from "@/ai/text-measure";

const SVG_OUT_DIR =
  "/Users/shivanshsaxena/.gemini/antigravity/brain/463d9012-2faf-4126-819a-3704d8ee37b5/scratch/diagrams";

function renderLayoutToSvg(
  name: string,
  nodes: AINode[],
  edges: AIEdge[],
  elkOut: ElkLayoutOutput,
): string {
  const allBoxes = [
    ...Array.from(elkOut.nodes.values()),
    ...Array.from(elkOut.groups.values()),
  ];
  const maxX = Math.max(...allBoxes.map((b) => b.x + b.width), 600) + 80;
  const maxY = Math.max(...allBoxes.map((b) => b.y + b.height), 400) + 80;

  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${maxX}" height="${maxY}" viewBox="0 0 ${maxX} ${maxY}" style="background:#f8f6f2;font-family:Helvetica,sans-serif">`,
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#2b2a28"/></marker></defs>`,
  ];

  for (const g of elkOut.groups.values()) {
    parts.push(
      `<rect x="${g.x}" y="${g.y}" width="${g.width}" height="${g.height}" rx="8" fill="#f3efe8" stroke="#8b857c" stroke-dasharray="5,4"/>`,
      `<text x="${g.x + 12}" y="${g.y + 22}" font-size="12" font-weight="600" fill="#5c574f">${esc(g.label)}</text>`,
    );
  }

  for (const n of nodes) {
    const pos = elkOut.nodes.get(n.id);
    if (!pos) continue;
    const fill = n.backgroundColor ?? (n.shape === "diamond" ? "#FFF1D6" : "#ffffff");
    const stroke = n.strokeColor ?? "#B8B5AD";
    if (n.shape === "diamond") {
      const cx = pos.x + pos.width / 2;
      const cy = pos.y + pos.height / 2;
      const pts = `${cx},${pos.y} ${pos.x + pos.width},${cy} ${cx},${pos.y + pos.height} ${pos.x},${cy}`;
      parts.push(
        `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`,
        `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="13" font-weight="600" fill="#252824">${esc(n.label)}</text>`,
      );
    } else {
      parts.push(
        `<rect x="${pos.x}" y="${pos.y}" width="${pos.width}" height="${pos.height}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`,
        `<text x="${pos.x + pos.width / 2}" y="${pos.y + pos.height / 2 + 4}" text-anchor="middle" font-size="13" font-weight="600" fill="#252824">${esc(n.label)}</text>`,
      );
    }
  }

  edges.forEach((e, idx) => {
    const pts = elkOut.edgeRoutes.get(edgeKey(e, idx));
    if (!pts || pts.length < 2) return;
    const d = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
    parts.push(
      `<path d="${d}" fill="none" stroke="#2b2a28" stroke-width="1.5" marker-end="url(#arrow)"/>`,
    );
    if (e.label) {
      const lbl = elkOut.edgeLabels.get(edgeKey(e, idx));
      if (lbl) {
        parts.push(
          `<rect x="${lbl.x}" y="${lbl.y}" width="${lbl.width}" height="${lbl.height}" rx="4" fill="#f8f6f2" stroke="none"/>`,
          `<text x="${lbl.x + lbl.width / 2}" y="${lbl.y + lbl.height / 2 + 4}" text-anchor="middle" font-size="11" fill="#5c574f">${esc(e.label)}</text>`,
        );
      }
    }
  });

  parts.push("</svg>");
  mkdirSync(SVG_OUT_DIR, { recursive: true });
  writeFileSync(join(SVG_OUT_DIR, `${name}.svg`), parts.join("\n"), "utf8");
  return parts.join("\n");
}

async function verifyFixture(
  name: string,
  rawNodes: AINode[],
  rawEdges: AIEdge[],
  rawGroups: AIGroup[] = [],
) {
  const validated = validateAndNormalizeGraph(rawNodes, rawEdges, rawGroups);
  expect(validated.valid).toBe(true);

  const elkOut = await layoutAndRouteWithElk(
    validated.nodes,
    validated.edges,
    "diagram",
    { x: 120, y: 120 },
    validated.groups,
  );

  // Fill any missing edge label positions safely before geometry validation
  const nodeBoxes: RectBox[] = Array.from(elkOut.nodes.values());
  const placedLabels: RectBox[] = [];
  validated.edges.forEach((e, idx) => {
    if (!e.label) return;
    const rk = edgeKey(e, idx);
    if (elkOut.edgeLabels.has(rk)) {
      const existing = elkOut.edgeLabels.get(rk)!;
      placedLabels.push({ id: `${rk}_lbl`, ...existing });
      return;
    }
    const pts = elkOut.edgeRoutes.get(rk);
    if (!pts) return;
    const sz = measureEdgeLabelSize(e.label);
    const pos = placeEdgeLabelSafely(pts, sz.width, sz.height, nodeBoxes, placedLabels);
    elkOut.edgeLabels.set(rk, { x: pos.x, y: pos.y, width: sz.width, height: sz.height });
    placedLabels.push({ id: `${rk}_lbl`, x: pos.x, y: pos.y, width: sz.width, height: sz.height });
  });

  // Verify text bounding boxes fit inside every node
  const textBoxes: TextBoundingBox[] = [];
  for (const n of validated.nodes) {
    const pos = elkOut.nodes.get(n.id)!;
    const m = pos.measured ?? measureNodeGeometry(n);
    const contentW = Math.max(m.titleBlockWidth, m.descriptionBlockWidth);
    const contentH =
      m.titleBlockHeight + (m.descriptionBlockHeight > 0 ? 6 + m.descriptionBlockHeight : 0);
    textBoxes.push({
      id: `${n.id}_txt`,
      containerId: n.id,
      x: pos.x + (pos.width - contentW) / 2,
      y: pos.y + (pos.height - contentH) / 2,
      width: contentW,
      height: contentH,
    });
  }

  const { rects, routedEdges } = toGeometryCheckInputs(
    elkOut.nodes,
    validated.edges,
    elkOut.edgeRoutes,
    elkOut.edgeLabels,
  );
  const geo = validateDiagramGeometry(rects, routedEdges, textBoxes);
  expect(geo.violations, `Geometry violations in ${name}: ${JSON.stringify(geo.violations)}`).toEqual([]);

  renderLayoutToSvg(name, validated.nodes, validated.edges, elkOut);
  return { validated, elkOut };
}

describe("Semantic schema & graph validation", () => {
  it("strips hallucinated layout coordinates from LLM node output", () => {
    const parsed = aiNodeSchema.parse({
      id: "n1",
      label: "API Gateway",
      x: 999,
      y: 888,
      width: 50,
      height: 20,
      layer: "gateway",
    });
    expect(parsed).not.toHaveProperty("x");
    expect(parsed).not.toHaveProperty("y");
    expect(parsed).not.toHaveProperty("width");
    expect(parsed).not.toHaveProperty("height");
    expect(parsed.layer).toBe("gateway");
  });

  it("rejects self-loops, duplicate edges, and missing endpoints while preserving duplicate labels", () => {
    const res = validateAndNormalizeGraph(
      [
        { id: "n1", label: "Worker", shape: "rectangle" },
        { id: "n2", label: "Worker", shape: "rectangle" },
      ],
      [
        { from: "n1", to: "n1" }, // self-loop
        { from: "n1", to: "n2", label: "sync" },
        { from: "n1", to: "n2", label: "sync" }, // duplicate
        { from: "n1", to: "missing" }, // missing endpoint
      ],
    );
    expect(res.nodes).toHaveLength(2);
    expect(res.ambiguousLabels).toEqual(["worker"]);
    expect(res.edges).toHaveLength(1);
    expect(res.issues.some((i) => i.code === "SELF_LOOP")).toBe(true);
    expect(res.issues.some((i) => i.code === "DUPLICATE_EDGE")).toBe(true);
    expect(res.issues.some((i) => i.code === "MISSING_ENDPOINT")).toBe(true);
  });

  it("measures wrapped labels and secondary descriptions without clipping", () => {
    const m = measureNodeGeometry({
      label: "Distributed Payment Settlement Orchestrator",
      description: "Handles idempotent retries and ledger commits",
      shape: "rectangle",
    });
    expect(m.titleLines.length).toBeGreaterThan(1);
    expect(m.descriptionLines.length).toBeGreaterThan(1);
    expect(m.height).toBeGreaterThan(90);
    expect(m.width).toBeGreaterThanOrEqual(m.titleBlockWidth + m.paddingX * 2);
  });
});

describe("7-fixture visual & geometric regression suite", () => {
  it("1. Simple linear flowchart", async () => {
    await verifyFixture(
      "01-linear-flowchart",
      [
        { id: "n1", label: "User Request", shape: "ellipse", layer: "client" },
        { id: "n2", label: "Validate Token", shape: "diamond", layer: "gateway" },
        { id: "n3", label: "Process Order", shape: "rectangle", layer: "business" },
        { id: "n4", label: "Save to Postgres", shape: "rectangle", layer: "data" },
      ],
      [
        { from: "n1", to: "n2", label: "HTTPS" },
        { from: "n2", to: "n3", label: "Valid" },
        { from: "n3", to: "n4", label: "SQL" },
      ],
    );
  });

  it("2. One-to-many architecture", async () => {
    await verifyFixture(
      "02-one-to-many",
      [
        { id: "gw", label: "API Gateway", shape: "rectangle", layer: "gateway" },
        { id: "s1", label: "Users Service", shape: "rectangle", layer: "business" },
        { id: "s2", label: "Orders Service", shape: "rectangle", layer: "business" },
        { id: "s3", label: "Billing Service", shape: "rectangle", layer: "business" },
        { id: "s4", label: "Search Service", shape: "rectangle", layer: "business" },
      ],
      [
        { from: "gw", to: "s1" },
        { from: "gw", to: "s2" },
        { from: "gw", to: "s3" },
        { from: "gw", to: "s4" },
      ],
    );
  });

  it("3. Many-to-one architecture", async () => {
    await verifyFixture(
      "03-many-to-one",
      [
        { id: "a", label: "Web Client", shape: "ellipse", layer: "client" },
        { id: "b", label: "Mobile iOS", shape: "ellipse", layer: "client" },
        { id: "c", label: "Partner CLI", shape: "ellipse", layer: "client" },
        { id: "agg", label: "Unified Telemetry Collector", shape: "rectangle", layer: "gateway" },
      ],
      [
        { from: "a", to: "agg" },
        { from: "b", to: "agg" },
        { from: "c", to: "agg" },
      ],
    );
  });

  it("4. Complex microservices architecture with groups and descriptions", async () => {
    await verifyFixture(
      "04-microservices-grouped",
      [
        { id: "web", label: "Web App", shape: "ellipse", layer: "client" },
        { id: "gw", label: "Edge API Gateway", description: "Rate limiting & JWT", shape: "rectangle", layer: "gateway" },
        { id: "ord", label: "Order Service", shape: "rectangle", groupId: "core" },
        { id: "pay", label: "Payment Service", shape: "rectangle", groupId: "core" },
        { id: "inv", label: "Inventory Service", shape: "rectangle", groupId: "core" },
        { id: "pg", label: "PostgreSQL Primary", shape: "rectangle", layer: "data" },
        { id: "redis", label: "Redis Cluster", shape: "rectangle", layer: "data" },
      ],
      [
        { from: "web", to: "gw", label: "REST" },
        { from: "gw", to: "ord", label: "gRPC" },
        { from: "ord", to: "pay" },
        { from: "ord", to: "inv" },
        { from: "ord", to: "pg" },
        { from: "pay", to: "pg" },
        { from: "inv", to: "redis" },
      ],
      [{ id: "core", label: "Core Commerce Services" }],
    );
  });

  it("5. Shared database dependencies", async () => {
    await verifyFixture(
      "05-shared-db",
      [
        { id: "s1", label: "Auth API", shape: "rectangle", layer: "application" },
        { id: "s2", label: "Profile API", shape: "rectangle", layer: "application" },
        { id: "s3", label: "Audit Worker", shape: "rectangle", layer: "worker" },
        { id: "db", label: "Shared Postgres", shape: "rectangle", layer: "data" },
        { id: "cache", label: "Shared Redis", shape: "rectangle", layer: "data" },
      ],
      [
        { from: "s1", to: "db" },
        { from: "s2", to: "db" },
        { from: "s3", to: "db" },
        { from: "s1", to: "cache" },
        { from: "s2", to: "cache" },
      ],
    );
  });

  it("6. Event-driven architecture", async () => {
    await verifyFixture(
      "06-event-driven",
      [
        { id: "api", label: "Ingest API", shape: "rectangle", layer: "application" },
        { id: "bus", label: "Kafka Event Bus", shape: "rectangle", layer: "worker" },
        { id: "w1", label: "Email Worker", shape: "rectangle", layer: "worker" },
        { id: "w2", label: "Analytics Consumer", shape: "rectangle", layer: "worker" },
        { id: "dw", label: "BigQuery Warehouse", shape: "rectangle", layer: "data" },
      ],
      [
        { from: "api", to: "bus", label: "publish" },
        { from: "bus", to: "w1", label: "consume" },
        { from: "bus", to: "w2", label: "consume" },
        { from: "w2", to: "dw", label: "batch load" },
      ],
    );
  });

  it("7. Large 36-node diagram", async () => {
    const nodes: AINode[] = Array.from({ length: 36 }, (_, i) => ({
      id: `n${i}`,
      label: `Component ${i + 1}`,
      shape: "rectangle",
      layer: i < 4 ? "client" : i < 10 ? "gateway" : i < 24 ? "business" : "data",
    }));
    const edges: AIEdge[] = [];
    for (let i = 0; i < 35; i++) {
      edges.push({ from: `n${i}`, to: `n${i + 1}` });
      if (i + 6 < 36 && i % 5 === 0) {
        edges.push({ from: `n${i}`, to: `n${i + 6}` });
      }
    }
    await verifyFixture("07-large-36-nodes", nodes, edges);
  });
});

describe("StreamingConstructionSession reconciliation", () => {
  it("reconciles groups, node dimensions, arrow routes, and edge labels together", async () => {
    let latest: ExcalidrawElement[] = [];
    const session = new StreamingConstructionSession(
      "diagram",
      { ...DEFAULT_CONSTRUCTION_PREFS, style: "instant" },
      true,
      {
        onUpsertElements: (els) => {
          latest = els;
        },
        onRemoveElements: () => {},
        onCursorUpdate: () => {},
        onStatusChange: () => {},
      },
    );

    session.enqueueEvent({ type: "group_created", id: "g1", label: "Backend", nodeIds: ["a", "b"] });
    session.enqueueEvent({
      type: "node_created",
      node: { id: "a", label: "Gateway", shape: "rectangle", groupId: "g1" },
    });
    session.enqueueEvent({
      type: "node_created",
      node: { id: "b", label: "Service With Longer Name", shape: "rectangle", groupId: "g1" },
    });
    session.enqueueEvent({
      type: "edge_created",
      edge: { id: "e1", from: "a", to: "b", label: "HTTP" },
    });
    session.enqueueEvent({ type: "generation_completed" });

    await new Promise((r) => setTimeout(r, 80));

    expect(latest.some((e) => e.id.includes("_grp_g1"))).toBe(true);
    const arrow = latest.find((e) => e.type === "arrow");
    const edgeLbl = latest.find(
      (e) => e.type === "text" && (e as unknown as { containerId?: string }).containerId === arrow?.id,
    );
    expect(arrow).toBeDefined();
    expect(edgeLbl).toBeDefined();
  });

  it("8. Authentication Flowchart benchmark (palette, retry loop, Phase A/B/C commit)", async () => {
    const authNodes: AINode[] = [
      { id: "u", label: "User", shape: "ellipse", layer: "client" },
      { id: "lp", label: "Login Page", shape: "rectangle", layer: "client" },
      { id: "as", label: "Authentication Service", shape: "rectangle", layer: "application" },
      { id: "vc", label: "Validate Credentials", shape: "diamond", layer: "business" },
      { id: "db", label: "Dashboard", shape: "rectangle", layer: "data" },
      { id: "err", label: "Error Message", shape: "rectangle", layer: "data" },
    ];
    const authEdges: AIEdge[] = [
      { id: "e1", from: "u", to: "lp" },
      { id: "e2", from: "lp", to: "as" },
      { id: "e3", from: "as", to: "vc" },
      { id: "e4", from: "vc", to: "db", label: "Success" },
      { id: "e5", from: "vc", to: "err", label: "Failure" },
      { id: "e6", from: "err", to: "lp", label: "Retry" },
    ];

    await verifyFixture("08-auth-flowchart", authNodes, authEdges);

    // Verify Phase A -> Phase B -> Phase C streaming + onCommitElements + semantic colors
    let committed: ExcalidrawElement[] = [];
    const session = new StreamingConstructionSession(
      "flowchart",
      { ...DEFAULT_CONSTRUCTION_PREFS, style: "instant" },
      true,
      {
        onUpsertElements: () => {},
        onCommitElements: (els) => {
          committed = els;
        },
        onRemoveElements: () => {},
        onCursorUpdate: () => {},
        onStatusChange: () => {},
      },
    );
    for (const n of authNodes) session.enqueueEvent({ type: "node_created", node: n });
    for (const e of authEdges) session.enqueueEvent({ type: "edge_created", edge: e });
    session.enqueueEvent({ type: "generation_completed" });

    await new Promise((r) => setTimeout(r, 80));

    expect(committed.length).toBeGreaterThanOrEqual(authNodes.length * 2 + authEdges.length);
    const decisionEl = committed.find((e) => e.type === "diamond");
    expect(decisionEl?.backgroundColor).toBe("#FFF1D6");
    const successEl = committed.find((e) => e.backgroundColor === "#E5F1EC");
    const errorEl = committed.find((e) => e.backgroundColor === "#FCE9E5");
    expect(successEl).toBeDefined();
    expect(errorEl).toBeDefined();
    expect(committed.every((e) => e.opacity === 100)).toBe(true);

    // Also verify grouped Authentication Flow preserves top-to-bottom hierarchy & transparent group behind nodes
    const groupedAuth: AINode[] = [
      { id: "u", label: "User", shape: "ellipse", groupId: "auth" },
      { id: "lp", label: "Login Page", shape: "rectangle", groupId: "auth" },
      { id: "as", label: "Authentication Service", shape: "rectangle", groupId: "auth" },
      { id: "vc", label: "Validate Credentials", shape: "diamond", groupId: "auth" },
      { id: "db", label: "Dashboard", shape: "rectangle", groupId: "auth" },
      { id: "err", label: "Error Message", shape: "rectangle", groupId: "auth" },
    ];
    let groupedCommitted: ExcalidrawElement[] = [];
    const groupedSession = new StreamingConstructionSession(
      "flowchart",
      { ...DEFAULT_CONSTRUCTION_PREFS, style: "instant" },
      true,
      {
        onUpsertElements: () => {},
        onCommitElements: (els) => {
          groupedCommitted = els;
        },
        onRemoveElements: () => {},
        onCursorUpdate: () => {},
        onStatusChange: () => {},
      },
    );
    groupedSession.enqueueEvent({
      type: "group_created",
      id: "auth",
      label: "Authentication Flow",
      nodeIds: groupedAuth.map((n) => n.id),
    });
    for (const n of groupedAuth) groupedSession.enqueueEvent({ type: "node_created", node: n });
    for (const e of authEdges) groupedSession.enqueueEvent({ type: "edge_created", edge: e });
    groupedSession.enqueueEvent({ type: "generation_completed" });
    await new Promise((r) => setTimeout(r, 80));

    const grpBoxIdx = groupedCommitted.findIndex((e) => e.id.includes("_grp_auth"));
    const firstNodeIdx = groupedCommitted.findIndex((e) => e.id.includes("_node_"));
    expect(grpBoxIdx).toBe(0);
    expect(firstNodeIdx).toBeGreaterThan(grpBoxIdx);
    expect(groupedCommitted[grpBoxIdx]!.backgroundColor).toBe("transparent");
    expect(groupedCommitted.every((e) => e.opacity === 100)).toBe(true);

    const lpEl = groupedCommitted.find((e) => e.id.includes("_node_lp_"))!;
    const asEl = groupedCommitted.find((e) => e.id.includes("_node_as_"))!;
    const vcEl = groupedCommitted.find((e) => e.id.includes("_node_vc_"))!;
    const dbEl = groupedCommitted.find((e) => e.id.includes("_node_db_"))!;
    expect(lpEl.y).toBeLessThan(asEl.y);
    expect(asEl.y).toBeLessThan(vcEl.y);
    expect(vcEl.y).toBeLessThan(dbEl.y);

    // Also verify layerless Authentication Flowchart (no explicit layer hints)
    const layerlessAuth: AINode[] = [
      { id: "u", label: "User", shape: "ellipse" },
      { id: "lp", label: "Login Page", shape: "rectangle" },
      { id: "as", label: "Authentication Service", shape: "rectangle" },
      { id: "vc", label: "Validate Credentials", shape: "diamond" },
      { id: "db", label: "Dashboard", shape: "rectangle" },
      { id: "err", label: "Error Message", shape: "rectangle" },
    ];
    const { elkOut: layerlessOut } = await verifyFixture(
      "08-auth-flowchart-layerless",
      layerlessAuth,
      authEdges,
    );
    expect(layerlessOut.nodes.get("u")!.y).toBeLessThan(layerlessOut.nodes.get("lp")!.y);
    expect(layerlessOut.nodes.get("lp")!.y).toBeLessThan(layerlessOut.nodes.get("as")!.y);
    expect(layerlessOut.nodes.get("as")!.y).toBeLessThan(layerlessOut.nodes.get("vc")!.y);
    expect(layerlessOut.nodes.get("vc")!.y).toBeLessThan(layerlessOut.nodes.get("db")!.y);
    expect(layerlessOut.nodes.get("vc")!.y).toBeLessThan(layerlessOut.nodes.get("err")!.y);

    // Verify flowchart mode ignores misleading LLM layer tags & sets elbowed=false so Excalidraw preserves ELK points
    const misleadingLayers: AINode[] = [
      { id: "u", label: "User", shape: "ellipse", layer: "client" },
      { id: "lp", label: "Login Page", shape: "rectangle", layer: "client" },
      { id: "as", label: "Authentication Service", shape: "rectangle", layer: "application" },
      { id: "vc", label: "Validate Credentials", shape: "diamond", layer: "gateway" },
      { id: "db", label: "Dashboard", shape: "rectangle", layer: "data" },
      { id: "err", label: "Error Message", shape: "rectangle", layer: "business" },
    ];
    const fcOut = await layoutAndRouteWithElk(misleadingLayers, authEdges, "flowchart", { x: 120, y: 120 });
    expect(fcOut.nodes.get("u")!.y).toBeLessThan(fcOut.nodes.get("lp")!.y);
    expect(fcOut.nodes.get("lp")!.y).toBeLessThan(fcOut.nodes.get("as")!.y);
    expect(fcOut.nodes.get("as")!.y).toBeLessThan(fcOut.nodes.get("vc")!.y);
    expect(fcOut.nodes.get("vc")!.y).toBeLessThan(fcOut.nodes.get("db")!.y);
    expect(fcOut.nodes.get("vc")!.y).toBeLessThan(fcOut.nodes.get("err")!.y);

    // Verify Diagram mode ALSO ignores same-partition squashing when edges connect nodes
    const diagSameLayer = await layoutAndRouteWithElk(
      misleadingLayers.map((n, i) => ({ ...n, layer: i < 3 ? "client" : n.layer })),
      authEdges,
      "diagram",
      { x: 120, y: 120 },
    );
    expect(diagSameLayer.nodes.get("u")!.y).toBeLessThan(diagSameLayer.nodes.get("lp")!.y);
    expect(diagSameLayer.nodes.get("lp")!.y).toBeLessThan(diagSameLayer.nodes.get("as")!.y);
    expect(diagSameLayer.nodes.get("as")!.y).toBeLessThan(diagSameLayer.nodes.get("vc")!.y);
    expect(
      committed
        .filter((e) => e.type === "arrow")
        .every((e) => (e as unknown as { elbowed?: boolean }).elbowed === false),
    ).toBe(true);
  });

  it("9. Multiple independent diagrams on one canvas (Auth + Order Processing + 3rd diagram)", async () => {
    const authNodes: AINode[] = [
      { id: "u", label: "User", shape: "ellipse", layer: "client" },
      { id: "lp", label: "Login Page", shape: "rectangle", layer: "client" },
      { id: "as", label: "Authentication Service", shape: "rectangle", layer: "application" },
      { id: "vc", label: "Validate Credentials", shape: "diamond", layer: "business" },
      { id: "db", label: "Dashboard", shape: "rectangle", layer: "data" },
      { id: "err", label: "Error Message", shape: "rectangle", layer: "data" },
    ];
    const authEdges: AIEdge[] = [
      { id: "a1", from: "u", to: "lp" },
      { id: "a2", from: "lp", to: "as" },
      { id: "a3", from: "as", to: "vc" },
      { id: "a4", from: "vc", to: "db", label: "Success" },
      { id: "a5", from: "vc", to: "err", label: "Failure" },
      { id: "a6", from: "err", to: "lp", label: "Retry" },
    ];

    const orderNodes: AINode[] = [
      { id: "cust", label: "Customer", shape: "ellipse", layer: "client" },
      { id: "po", label: "Place Order", shape: "rectangle", layer: "application" },
      { id: "pg", label: "Payment Gateway", shape: "rectangle", layer: "gateway" },
      { id: "ps", label: "Payment Successful", shape: "rectangle", layer: "business" },
      { id: "pf", label: "Payment Failed", shape: "rectangle", layer: "business" },
      { id: "inv", label: "Inventory Service", shape: "rectangle", layer: "business" },
      { id: "oc", label: "Order Confirmation", shape: "rectangle", layer: "data" },
      { id: "ref", label: "Refund Process", shape: "rectangle", layer: "worker" },
    ];
    const orderEdges: AIEdge[] = [
      { id: "o1", from: "cust", to: "po" },
      { id: "o2", from: "po", to: "pg" },
      { id: "o3", from: "pg", to: "ps" },
      { id: "o4", from: "pg", to: "pf" },
      { id: "o5", from: "ps", to: "inv" },
      { id: "o6", from: "inv", to: "oc" },
      { id: "o7", from: "pf", to: "ref" },
    ];

    const thirdNodes: AINode[] = [
      { id: "t1", label: "Metrics Agent", shape: "rectangle", layer: "client" },
      { id: "t2", label: "Prometheus", shape: "rectangle", layer: "data" },
    ];
    const thirdEdges: AIEdge[] = [{ id: "te1", from: "t1", to: "t2" }];

    let canvas: ExcalidrawElement[] = [];

    const runDiagram = async (nodes: AINode[], edges: AIEdge[]) => {
      const origin = findAvailableDiagramOrigin(canvas);
      const diagramId = createDiagramId();
      let committed: ExcalidrawElement[] = [];
      const session = new StreamingConstructionSession(
        "flowchart",
        { ...DEFAULT_CONSTRUCTION_PREFS, style: "instant" },
        true,
        {
          onUpsertElements: () => {},
          onCommitElements: (els) => {
            committed = els;
          },
          onRemoveElements: () => {},
          onCursorUpdate: () => {},
          onStatusChange: () => {},
        },
        { origin, diagramId },
      );
      for (const n of nodes) session.enqueueEvent({ type: "node_created", node: n });
      for (const e of edges) session.enqueueEvent({ type: "edge_created", edge: e });
      session.enqueueEvent({ type: "generation_completed" });
      await new Promise((r) => setTimeout(r, 80));
      canvas = [...canvas, ...committed];
      return { diagramId, committed };
    };

    const diagA = await runDiagram(authNodes, authEdges);
    const authSnapshot = diagA.committed.map((e) => ({ id: e.id, x: e.x, y: e.y }));

    const diagB = await runDiagram(orderNodes, orderEdges);
    const diagC = await runDiagram(thirdNodes, thirdEdges);

    // 1. Auth diagram remained completely unchanged
    expect(
      diagA.committed.map((e) => ({ id: e.id, x: e.x, y: e.y })),
    ).toEqual(authSnapshot);

    // 2. Order diagram contains only its 8 nodes (no Auth nodes)
    const orderShapeNodes = diagB.committed.filter(
      (e) => e.type === "rectangle" || e.type === "ellipse" || e.type === "diamond",
    );
    expect(orderShapeNodes).toHaveLength(8);
    expect(diagA.diagramId).not.toBe(diagB.diagramId);
    expect(diagB.diagramId).not.toBe(diagC.diagramId);

    // 3. Bounding boxes of Diagram A, B, and C do not overlap
    const bbox = (els: ExcalidrawElement[]) => ({
      minX: Math.min(...els.map((e) => e.x)),
      maxX: Math.max(...els.map((e) => e.x + (e.width || 0))),
    });
    const boxA = bbox(diagA.committed);
    const boxB = bbox(diagB.committed);
    const boxC = bbox(diagC.committed);
    expect(boxB.minX).toBeGreaterThan(boxA.maxX + 100);
    expect(boxC.minX).toBeGreaterThan(boxB.maxX + 100);

    // 4. Moving and deleting Diagram B independently + undo/redo leaves Diagram A untouched
    let selected: Record<string, boolean> = {};
    const executor = new CanvasCommandExecutor({
      getElements: () => canvas,
      getSelectedIds: () => selected,
      updateScene: ({ elements: nextEls, selectedIds: nextSel }) => {
        canvas = nextEls;
        if (nextSel) selected = nextSel;
      },
    });

    await executor.execute({
      type: "move_elements",
      target: { kind: "by_group", groupId: diagB.diagramId },
      dx: 0,
      dy: 120,
    });
    expect(canvas.find((e) => e.id === diagA.committed[0]!.id)!.y).toBe(authSnapshot[0]!.y);
    expect(canvas.find((e) => e.id === diagB.committed[0]!.id)!.y).toBe(diagB.committed[0]!.y + 120);

    await executor.execute({
      type: "delete_group",
      target: { kind: "by_group", groupId: diagB.diagramId },
      confirmed: true,
    });
    expect(canvas.some((e) => e.groupIds?.includes(diagB.diagramId))).toBe(false);
    expect(canvas.some((e) => e.groupIds?.includes(diagA.diagramId))).toBe(true);

    await executor.execute({ type: "undo" });
    expect(canvas.some((e) => e.groupIds?.includes(diagB.diagramId))).toBe(true);
  });
});
