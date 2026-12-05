import type { Box, DiagramGraph, LaidOutEdge, Point } from "./types";

export const right = (b: Box) => b.x + b.width;
export const bottom = (b: Box) => b.y + b.height;
export const cx = (b: Box) => b.x + b.width / 2;
export const cy = (b: Box) => b.y + b.height / 2;
export const center = (b: Box): Point => ({ x: cx(b), y: cy(b) });

export function overlaps(a: Box, b: Box, margin = 0): boolean {
  return a.x < b.x + b.width + margin && b.x < a.x + a.width + margin && a.y < b.y + b.height + margin && b.y < a.y + a.height + margin;
}

export function inside(inner: Box, outer: Box, tol = 0.5): boolean {
  return (
    inner.x >= outer.x - tol &&
    inner.y >= outer.y - tol &&
    right(inner) <= right(outer) + tol &&
    bottom(inner) <= bottom(outer) + tol
  );
}

export function unionBox(boxes: Box[]): Box {
  if (boxes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map(right));
  const y1 = Math.max(...boxes.map(bottom));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export function pointsBox(points: Point[]): Box {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { x: x0, y: y0, width: Math.max(...xs) - x0, height: Math.max(...ys) - y0 };
}

export function roundBox<T extends Box>(b: T): T {
  return { ...b, x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) };
}

/**
 * Where the ray from `b`'s centre towards `toward` leaves `b`'s border.
 * Used by non-orthogonal recipes so arrows start and end on card borders.
 */
export function borderPoint(b: Box, toward: Point): Point {
  const c = center(b);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return { x: c.x, y: b.y };
  const sx = dx === 0 ? Infinity : b.width / 2 / Math.abs(dx);
  const sy = dy === 0 ? Infinity : b.height / 2 / Math.abs(dy);
  const s = Math.min(sx, sy);
  return { x: Math.round(c.x + dx * s), y: Math.round(c.y + dy * s) };
}

/** Straight edge between two cards, from border to border. */
export function straightEdge(a: Box, b: Box): Point[] {
  return [borderPoint(a, center(b)), borderPoint(b, center(a))];
}

/**
 * Cleans a polyline: rounds, snaps ELK's sub-pixel jogs so every segment is
 * exactly horizontal or vertical, and drops duplicate and collinear points.
 */
export function tidyPolyline(points: Point[]): Point[] {
  const pts = points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const last = i === pts.length - 1;
    if (Math.abs(a.x - b.x) <= 2 && a.x !== b.x) {
      if (last) a.x = b.x;
      else b.x = a.x;
    }
    if (Math.abs(a.y - b.y) <= 2 && a.y !== b.y) {
      if (last) a.y = b.y;
      else b.y = a.y;
    }
  }
  const out: Point[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (prev && prev.x === p.x && prev.y === p.y) continue;
    out.push(p);
  }
  for (let i = out.length - 2; i >= 1; i--) {
    const a = out[i - 1]!;
    const b = out[i]!;
    const c = out[i + 1]!;
    if ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)) out.splice(i, 1);
  }
  return out;
}

/** Distance from p to segment a–b. */
export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** True when segment a–b passes through the inside of `box` shrunk by `inset`. */
export function segmentHitsBox(a: Point, b: Point, box: Box, inset = 2): boolean {
  const x0 = box.x + inset;
  const x1 = box.x + box.width - inset;
  const y0 = box.y + inset;
  const y1 = box.y + box.height - inset;
  if (x1 <= x0 || y1 <= y0) return false;
  // Liang–Barsky clip.
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const clip = (p: number, q: number) => {
    if (p === 0) return q > 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (!clip(-dx, a.x - x0)) return false;
  if (!clip(dx, x1 - a.x)) return false;
  if (!clip(-dy, a.y - y0)) return false;
  if (!clip(dy, y1 - a.y)) return false;
  return t1 - t0 > 1e-6;
}

export function translateGraph(graph: DiagramGraph, dx: number, dy: number): DiagramGraph {
  dx = Math.round(dx);
  dy = Math.round(dy);
  const mv = <T extends Box>(b: T): T => ({ ...b, x: b.x + dx, y: b.y + dy });
  const mp = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });
  return {
    ...graph,
    nodes: graph.nodes.map(mv),
    groups: graph.groups.map((g) => ({ ...mv(g), labelBox: mv(g.labelBox) })),
    edges: graph.edges.map((e) => ({ ...e, points: e.points.map(mp), ...(e.label ? { label: mv(e.label) } : {}) })),
    decorations: graph.decorations.map((d) => ({ ...d, box: mv(d.box), ...(d.points ? { points: d.points.map(mp) } : {}) })),
    bounds: mv(graph.bounds),
  };
}

export function graphBounds(graph: Omit<DiagramGraph, "bounds">): Box {
  return unionBox([
    ...graph.nodes,
    ...graph.groups,
    ...graph.groups.map((g) => g.labelBox),
    ...graph.edges.flatMap((e) => [pointsBox(e.points), ...(e.label ? [e.label] : [])]),
    ...graph.decorations.map((d) => (d.points ? pointsBox(d.points) : d.box)),
  ]);
}

export function segmentsOf(e: Pick<LaidOutEdge, "points">): Array<[Point, Point]> {
  return e.points.slice(1).map((p, i) => [e.points[i]!, p] as [Point, Point]);
}
