/**
 * Geometry checks for a laid-out diagram (§10 Wave 1 "done when"): no
 * overlapping boxes, nodes inside group bounds, edges that start and end on
 * their bound element, no segment through another card, no merged
 * endpoints, readable size. Used by tests and by the eval script.
 */
import { DEFAULT_CANVAS_THEME } from "@sketchdoc/core/canvas-theme";
import { CARD } from "./measure";
import { inside, overlaps, segmentHitsBox, segmentsOf } from "./geometry";
import type { Box, DiagramGraph, Point } from "./types";

export interface GeometryIssue {
  rule:
    | "card-overlap"
    | "label-overlap"
    | "decoration-overlap"
    | "group-overlap"
    | "outside-group"
    | "edge-endpoint"
    | "edge-through-card"
    | "merged-endpoint"
    | "edge-not-orthogonal"
    | "too-small"
    | "unreadable";
  message: string;
}

/** Laptop viewport used for the "readable at 100 %" proxy. */
export const READABLE_VIEWPORT = { width: 1280, height: 720, minZoom: 0.6 } as const;

function onBorder(p: Point, b: Box, tol = 1.5): boolean {
  const withinX = p.x >= b.x - tol && p.x <= b.x + b.width + tol;
  const withinY = p.y >= b.y - tol && p.y <= b.y + b.height + tol;
  const onV = Math.abs(p.x - b.x) <= tol || Math.abs(p.x - (b.x + b.width)) <= tol;
  const onH = Math.abs(p.y - b.y) <= tol || Math.abs(p.y - (b.y + b.height)) <= tol;
  return (onV && withinY) || (onH && withinX);
}

export function checkGraph(graph: DiagramGraph): GeometryIssue[] {
  const issues: GeometryIssue[] = [];
  const add = (rule: GeometryIssue["rule"], message: string) => issues.push({ rule, message });
  const { nodes, groups, edges, decorations } = graph;

  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i]!;
    if (a.width < CARD.minWidth - 0.5 || a.height < CARD.minHeight - 0.5) add("too-small", `${a.id} is ${a.width}×${a.height}`);
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j]!;
      if (overlaps(a, b, 4)) add("card-overlap", `${a.id} / ${b.id}`);
    }
  }

  const containers = groups.filter((g) => g.container);
  for (let i = 0; i < containers.length; i++) {
    for (let j = i + 1; j < containers.length; j++) {
      if (overlaps(containers[i]!, containers[j]!)) add("group-overlap", `${containers[i]!.id} / ${containers[j]!.id}`);
    }
  }
  const containerOf = new Map(containers.map((g) => [g.id, g]));
  for (const n of nodes) {
    const g = n.node.group ? containerOf.get(n.node.group) : undefined;
    if (g && !inside(n, g)) add("outside-group", `${n.id} outside ${g.id}`);
    for (const c of containers) if (overlaps(n, c.labelBox)) add("label-overlap", `${n.id} covers the ${c.id} name`);
  }

  const labels = edges.flatMap((e) => (e.label ? [{ id: e.id, box: e.label }] : []));
  for (const l of labels) {
    for (const n of nodes) if (overlaps(l.box, n)) add("label-overlap", `label ${l.id} over ${n.id}`);
    for (const m of labels) if (m !== l && m.id > l.id && overlaps(l.box, m.box)) add("label-overlap", `label ${l.id} / ${m.id}`);
  }
  const solid = decorations.filter((d) => d.solid);
  for (const d of solid) {
    for (const n of nodes) if (overlaps(d.box, n)) add("decoration-overlap", `${d.id} over ${n.id}`);
    for (const l of labels) if (overlaps(d.box, l.box)) add("decoration-overlap", `${d.id} over label ${l.id}`);
  }

  const boxes = new Map<string, Box>([...nodes.map((n) => [n.id, n] as const), ...decorations.filter((d) => d.bindable).map((d) => [d.id, d.box] as const)]);
  const seen = new Set<string>();
  for (const e of edges) {
    const from = boxes.get(e.fromElement);
    const to = boxes.get(e.toElement);
    const first = e.points[0]!;
    const last = e.points[e.points.length - 1]!;
    if (!from || !onBorder(first, from)) add("edge-endpoint", `${e.id} does not start on ${e.fromElement}`);
    if (!to || !onBorder(last, to)) add("edge-endpoint", `${e.id} does not end on ${e.toElement}`);
    for (const [key, owner, p] of [
      ["s", e.fromElement, first],
      ["t", e.toElement, last],
    ] as const) {
      const k = `${owner}@${Math.round(p.x)},${Math.round(p.y)}`;
      if (seen.has(k)) add("merged-endpoint", `${e.id} ${key} at ${k}`);
      seen.add(k);
    }
    for (const [a, b] of segmentsOf(e)) {
      if (e.orthogonal && a.x !== b.x && a.y !== b.y) add("edge-not-orthogonal", e.id);
      for (const n of nodes) {
        if (n.id === e.fromElement || n.id === e.toElement) continue;
        if (segmentHitsBox(a, b, n)) add("edge-through-card", `${e.id} crosses ${n.id}`);
      }
    }
  }

  const zoom = Math.min(READABLE_VIEWPORT.width / graph.bounds.width, READABLE_VIEWPORT.height / graph.bounds.height);
  const labelPx = DEFAULT_CANVAS_THEME.font.labelSize * Math.min(1, zoom);
  if (zoom < READABLE_VIEWPORT.minZoom) {
    add("unreadable", `fits a laptop only at ${zoom.toFixed(2)}× (labels ${labelPx.toFixed(1)} px); bounds ${graph.bounds.width}×${graph.bounds.height}`);
  }
  return issues;
}
