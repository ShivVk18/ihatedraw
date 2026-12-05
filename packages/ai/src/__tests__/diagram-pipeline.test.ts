import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import { layoutDiagram, type Box, type DiagramLayout, type Point } from "../layout";
import { renderDiagram } from "../render";
import { DIAGRAM_LIMITS, parseDiagramSpecLenient, repairDiagram, type DiagramSpec } from "../schema";

const FIXTURES = ["url-shortener", "checkout-flow", "blog-er"] as const;

function loadFixture(name: string): DiagramSpec {
  const raw = readFileSync(join(__dirname, "fixtures", `${name}.json`), "utf8");
  return parseDiagramSpecLenient(raw);
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

/** True when `p` lies on the border of `b` (1px tolerance). */
function onBorder(p: Point, b: Box): boolean {
  const tol = 1;
  const withinX = p.x >= b.x - tol && p.x <= b.x + b.width + tol;
  const withinY = p.y >= b.y - tol && p.y <= b.y + b.height + tol;
  const onVertical = Math.abs(p.x - b.x) <= tol || Math.abs(p.x - (b.x + b.width)) <= tol;
  const onHorizontal = Math.abs(p.y - b.y) <= tol || Math.abs(p.y - (b.y + b.height)) <= tol;
  return (onVertical && withinY) || (onHorizontal && withinX);
}

/** True when the axis-aligned segment a→b passes through the inside of `box`. */
function segmentCrosses(a: Point, b: Point, box: Box): boolean {
  const inset = 2;
  const x0 = box.x + inset;
  const x1 = box.x + box.width - inset;
  const y0 = box.y + inset;
  const y1 = box.y + box.height - inset;
  if (a.x === b.x) return a.x > x0 && a.x < x1 && Math.max(a.y, b.y) > y0 && Math.min(a.y, b.y) < y1;
  if (a.y === b.y) return a.y > y0 && a.y < y1 && Math.max(a.x, b.x) > x0 && Math.min(a.x, b.x) < x1;
  return false;
}

describe("repairDiagram", () => {
  it("drops unknown-endpoint, duplicate and self-loop edges", () => {
    const url = loadFixture("url-shortener");
    expect(url.edges.some((e) => e.from === "ghost")).toBe(false);
    const keys = url.edges.map((e) => `${e.from}->${e.to}`);
    expect(new Set(keys).size).toBe(keys.length);

    const checkout = loadFixture("checkout-flow");
    expect(checkout.edges.some((e) => e.from === e.to)).toBe(false);
  });

  it("moves nodes with an unknown group into Other", () => {
    const blog = loadFixture("blog-er");
    expect(blog.nodes.find((n) => n.id === "category")?.group).toBe("other");
    expect(blog.groups.some((g) => g.id === "other" && g.label === "Other")).toBe(true);
  });

  it("keeps at most 4 edge labels and trims text to the limits", () => {
    const spec = repairDiagram({
      title: "t",
      groups: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
      nodes: [
        { id: "n1", label: "A Very Long Node Label That Goes On", type: "service", group: "a", note: "x".repeat(80) },
        { id: "n2", label: "Two", type: "database", group: "b" },
        { id: "n3", label: "Three", type: "cache", group: "b" },
        { id: "n4", label: "Four", type: "queue", group: "a" },
        { id: "n5", label: "Five", type: "worker", group: "a" },
      ],
      edges: [
        { from: "n1", to: "n2", label: "one label that is far too long", kind: "sync" },
        { from: "n1", to: "n3", label: "two", kind: "sync" },
        { from: "n1", to: "n4", label: "three", kind: "async" },
        { from: "n4", to: "n5", label: "four", kind: "async" },
        { from: "n5", to: "n2", label: "five", kind: "sync" },
      ],
    });
    expect(spec.edges.filter((e) => e.label).length).toBe(DIAGRAM_LIMITS.maxEdgeLabels);
    for (const n of spec.nodes) {
      expect(n.label.length).toBeLessThanOrEqual(DIAGRAM_LIMITS.labelChars);
      expect(n.label.split(" ").length).toBeLessThanOrEqual(DIAGRAM_LIMITS.labelWords);
      expect((n.note ?? "").length).toBeLessThanOrEqual(DIAGRAM_LIMITS.noteChars);
    }
    for (const e of spec.edges) expect((e.label ?? "").length).toBeLessThanOrEqual(DIAGRAM_LIMITS.edgeLabelChars);
  });
});

describe.each(FIXTURES)("layout + render: %s", (name) => {
  let spec: DiagramSpec;
  let layout: DiagramLayout;

  it("lays out", async () => {
    spec = loadFixture(name);
    layout = await layoutDiagram(spec, { x: 500, y: 300 });
    expect(layout.nodes).toHaveLength(spec.nodes.length);
    expect(layout.edges).toHaveLength(spec.edges.length);
    expect(layout.bounds.x).toBe(500);
    expect(layout.bounds.y).toBe(300);
    // Flows left to right: wider than tall.
    expect(layout.bounds.width).toBeGreaterThan(layout.bounds.height);
  });

  it("has no overlapping node boxes", () => {
    for (let i = 0; i < layout.nodes.length; i++) {
      for (let j = i + 1; j < layout.nodes.length; j++) {
        expect(overlaps(layout.nodes[i]!, layout.nodes[j]!), `${layout.nodes[i]!.id} / ${layout.nodes[j]!.id}`).toBe(false);
      }
    }
  });

  it("has no overlapping groups", () => {
    for (let i = 0; i < layout.groups.length; i++) {
      for (let j = i + 1; j < layout.groups.length; j++) {
        expect(overlaps(layout.groups[i]!, layout.groups[j]!)).toBe(false);
      }
    }
  });

  it("keeps every node inside its group bounds", () => {
    const groups = new Map(layout.groups.map((g) => [g.id, g]));
    for (const n of layout.nodes) {
      const g = groups.get(n.node.group);
      expect(g, `group of ${n.id}`).toBeDefined();
      expect(inside(n, g!), `${n.id} inside ${g!.id}`).toBe(true);
    }
  });

  it("routes edges orthogonally, from source border to target border, around other cards", () => {
    const boxes = new Map(layout.nodes.map((n) => [n.id, n as Box]));
    for (const e of layout.edges) {
      const pts = e.points;
      expect(pts.length).toBeGreaterThanOrEqual(2);
      expect(onBorder(pts[0]!, boxes.get(e.edge.from)!), `${e.id} start`).toBe(true);
      expect(onBorder(pts[pts.length - 1]!, boxes.get(e.edge.to)!), `${e.id} end`).toBe(true);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1]!;
        const b = pts[i]!;
        expect(a.x === b.x || a.y === b.y, `${e.id} segment ${i} orthogonal`).toBe(true);
        for (const n of layout.nodes) {
          if (n.id === e.edge.from || n.id === e.edge.to) continue;
          expect(segmentCrosses(a, b, n), `${e.id} crosses ${n.id}`).toBe(false);
        }
      }
    }
  });

  it("places edge labels clear of cards and of each other", () => {
    const labels = layout.edges.flatMap((e) => (e.label ? [e.label] : []));
    expect(labels.length).toBe(spec.edges.filter((e) => e.label).length);
    expect(labels.length).toBeLessThanOrEqual(DIAGRAM_LIMITS.maxEdgeLabels);
    for (const l of labels) {
      for (const n of layout.nodes) expect(overlaps(l, n), `label over ${n.id}`).toBe(false);
    }
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) expect(overlaps(labels[i]!, labels[j]!)).toBe(false);
    }
  });

  it("keeps a landscape aspect ratio that fits a screen", () => {
    const aspect = layout.bounds.width / layout.bounds.height;
    expect(aspect).toBeGreaterThan(1);
    expect(aspect).toBeLessThan(2.4);
  });

  it("never merges connectors at a shared endpoint", () => {
    const seen = new Set<string>();
    for (const e of layout.edges) {
      for (const [p, node] of [
        [e.points[0]!, e.edge.from],
        [e.points[e.points.length - 1]!, e.edge.to],
      ] as const) {
        const key = `${node}@${Math.round(p.x)},${Math.round(p.y)}`;
        expect(seen.has(key), `merged endpoint ${key}`).toBe(false);
        seen.add(key);
      }
    }
  });

  it("renders bound arrows whose endpoints sit on their cards", () => {
    const rendered = renderDiagram(layout, "test");
    const byId = new Map(rendered.elements.map((el) => [el.id, el]));
    const arrows = rendered.elements.filter((el) => el.type === "arrow");
    expect(arrows).toHaveLength(layout.edges.length);
    expect(rendered.elements.filter((el) => el.customData?.role === "edgeLabel").length).toBeLessThanOrEqual(4);

    for (const arrow of arrows) {
      const start = byId.get(arrow.startBinding?.elementId ?? "");
      const end = byId.get(arrow.endBinding?.elementId ?? "");
      expect(start?.customData?.role, `${arrow.id} start bound`).toBe("node");
      expect(end?.customData?.role, `${arrow.id} end bound`).toBe("node");
      expect(start!.boundElements?.some((b) => b.id === arrow.id)).toBe(true);
      expect(end!.boundElements?.some((b) => b.id === arrow.id)).toBe(true);

      const pts = arrow.points!;
      const first = { x: arrow.x + pts[0]![0], y: arrow.y + pts[0]![1] };
      const last = { x: arrow.x + pts[pts.length - 1]![0], y: arrow.y + pts[pts.length - 1]![1] };
      expect(onBorder(first, start as CanvasElement)).toBe(true);
      expect(onBorder(last, end as CanvasElement)).toBe(true);
    }

    // Cards and their texts stay inside the group container they belong to.
    for (const el of rendered.elements) {
      if (!el.frameId || el.type === "arrow") continue;
      const frame = byId.get(el.frameId)!;
      expect(frame.customData?.role).toBe("group");
      expect(inside(el, frame), `${el.id} inside ${frame.id}`).toBe(true);
    }
    // Group containers are drawn first (behind everything).
    const firstNonGroup = rendered.elements.findIndex((el) => !String(el.customData?.role).startsWith("group"));
    expect(rendered.elements.slice(firstNonGroup).some((el) => el.customData?.role === "group")).toBe(false);
  });
});
