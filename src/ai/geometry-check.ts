export interface RectBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextBoundingBox extends RectBox {
  containerId: string;
}

export interface RoutedEdgeGeometry {
  id: string;
  from: string;
  to: string;
  points: Array<{ x: number; y: number }>;
  labelBox?: RectBox;
}

export interface GeometryViolation {
  kind:
    | "node_overlap"
    | "edge_intersects_obstacle"
    | "arrowhead_inside_node"
    | "edge_label_intersection"
    | "text_overflow"
    | "invalid_connector_path"
    | "invalid_coords";
  message: string;
  ids: string[];
}

export interface GeometryValidationResult {
  valid: boolean;
  violations: GeometryViolation[];
}

export function rectsOverlap(a: RectBox, b: RectBox, tolerance = 0): boolean {
  return !(
    a.x + a.width - tolerance <= b.x ||
    b.x + b.width - tolerance <= a.x ||
    a.y + a.height - tolerance <= b.y ||
    b.y + b.height - tolerance <= a.y
  );
}

function pointStrictlyInsideRect(p: { x: number; y: number }, r: RectBox, margin = 2): boolean {
  return (
    p.x > r.x + margin &&
    p.x < r.x + r.width - margin &&
    p.y > r.y + margin &&
    p.y < r.y + r.height - margin
  );
}

function distanceToRectBoundary(p: { x: number; y: number }, r: RectBox): number {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.width));
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.height));
  if (dx > 0 || dy > 0) return Math.hypot(dx, dy);
  // Inside rect: distance to nearest edge
  return Math.min(
    p.x - r.x,
    r.x + r.width - p.x,
    p.y - r.y,
    r.y + r.height - p.y,
  );
}

/**
 * Liang-Barsky segment vs. AABB intersection test (shrunk by `margin` so boundary touches are allowed).
 */
export function segmentIntersectsRect(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  r: RectBox,
  margin = 1,
): boolean {
  const minX = r.x + margin;
  const maxX = r.x + r.width - margin;
  const minY = r.y + margin;
  const maxY = r.y + r.height - margin;
  if (minX >= maxX || minY >= maxY) return false;

  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  let t0 = 0;
  let t1 = 1;

  const checks: Array<[number, number]> = [
    [-dx, p1.x - minX],
    [dx, maxX - p1.x],
    [-dy, p1.y - minY],
    [dy, maxY - p1.y],
  ];

  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

export function validateDiagramGeometry(
  nodes: RectBox[],
  edges: RoutedEdgeGeometry[],
  textBoxes: TextBoundingBox[] = [],
): GeometryValidationResult {
  const violations: GeometryViolation[] = [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  // 1. Valid coordinates & no node-node overlap
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i]!;
    if (![a.x, a.y, a.width, a.height].every(Number.isFinite)) {
      violations.push({
        kind: "invalid_coords",
        message: `Node ${a.id} has non-finite coordinates`,
        ids: [a.id],
      });
      continue;
    }
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j]!;
      if (rectsOverlap(a, b, 1)) {
        violations.push({
          kind: "node_overlap",
          message: `Nodes ${a.id} and ${b.id} overlap`,
          ids: [a.id, b.id],
        });
      }
    }
  }

  // 2. Text bounding-box overflow checks
  for (const tb of textBoxes) {
    const container = nodeMap.get(tb.containerId);
    if (!container) continue;
    if (
      tb.x < container.x - 1 ||
      tb.y < container.y - 1 ||
      tb.x + tb.width > container.x + container.width + 1 ||
      tb.y + tb.height > container.y + container.height + 1
    ) {
      violations.push({
        kind: "text_overflow",
        message: `Text "${tb.id}" overflows container "${container.id}"`,
        ids: [tb.id, container.id],
      });
    }
  }

  // 3. Edges: valid endpoints, boundary attachment, no arrowheads inside nodes,
  //    no intersection with non-endpoint nodes, and no edge-label collisions
  const labelBoxes: RectBox[] = [];
  for (const edge of edges) {
    const src = nodeMap.get(edge.from);
    const dst = nodeMap.get(edge.to);
    if (
      !src ||
      !dst ||
      edge.points.length < 2 ||
      edge.points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))
    ) {
      violations.push({
        kind: "invalid_connector_path",
        message: `Edge ${edge.id} has missing endpoints or invalid points`,
        ids: [edge.id],
      });
      continue;
    }

    const startPt = edge.points[0]!;
    const endPt = edge.points[edge.points.length - 1]!;
    if (pointStrictlyInsideRect(startPt, src, 3)) {
      violations.push({
        kind: "arrowhead_inside_node",
        message: `Edge ${edge.id} start point is inside source node ${src.id}`,
        ids: [edge.id, src.id],
      });
    }
    if (pointStrictlyInsideRect(endPt, dst, 3)) {
      violations.push({
        kind: "arrowhead_inside_node",
        message: `Edge ${edge.id} end point is inside target node ${dst.id}`,
        ids: [edge.id, dst.id],
      });
    }

    if (distanceToRectBoundary(startPt, src) > 14 || distanceToRectBoundary(endPt, dst) > 14) {
      violations.push({
        kind: "invalid_connector_path",
        message: `Edge ${edge.id} endpoints are detached from node boundaries`,
        ids: [edge.id, src.id, dst.id],
      });
    }

    for (let s = 0; s < edge.points.length - 1; s++) {
      const p1 = edge.points[s]!;
      const p2 = edge.points[s + 1]!;
      for (const node of nodes) {
        if (node.id === edge.from || node.id === edge.to) continue;
        if (segmentIntersectsRect(p1, p2, node, 1)) {
          violations.push({
            kind: "edge_intersects_obstacle",
            message: `Edge ${edge.id} intersects non-endpoint node ${node.id}`,
            ids: [edge.id, node.id],
          });
        }
      }
    }

    if (edge.labelBox) {
      for (const node of nodes) {
        if (rectsOverlap(edge.labelBox, node, 1)) {
          violations.push({
            kind: "edge_label_intersection",
            message: `Edge label for ${edge.id} overlaps node ${node.id}`,
            ids: [edge.id, node.id],
          });
        }
      }
      for (const prevLbl of labelBoxes) {
        if (rectsOverlap(edge.labelBox, prevLbl, 1)) {
          violations.push({
            kind: "edge_label_intersection",
            message: `Edge label for ${edge.id} overlaps label ${prevLbl.id}`,
            ids: [edge.id, prevLbl.id],
          });
        }
      }
      labelBoxes.push(edge.labelBox);
    }
  }

  return { valid: violations.length === 0, violations };
}

/**
 * Finds a collision-free position for an edge label along its polyline segments.
 */
export function placeEdgeLabelSafely(
  points: Array<{ x: number; y: number }>,
  width: number,
  height: number,
  nodes: RectBox[],
  existingLabels: RectBox[],
): { x: number; y: number } {
  const midIdx = Math.floor(points.length / 2);
  const mp1 = points[Math.max(0, midIdx - 1)]!;
  const mp2 = points[Math.min(points.length - 1, midIdx)]!;
  const baseX = (mp1.x + mp2.x) / 2 - width / 2;
  const baseY = (mp1.y + mp2.y) / 2 - height / 2;

  const offsets: Array<[number, number]> = [
    [0, 0],
    [0, -height - 6],
    [0, height + 6],
    [width * 0.65, 0],
    [-width * 0.65, 0],
    [0, -(height + 18)],
    [0, height + 18],
  ];

  for (const [ox, oy] of offsets) {
    const candidate: RectBox = {
      id: "candidate",
      x: Math.round(baseX + ox),
      y: Math.round(baseY + oy),
      width,
      height,
    };
    const hitsNode = nodes.some((n) => rectsOverlap(candidate, n, 0));
    const hitsLbl = existingLabels.some((l) => rectsOverlap(candidate, l, 0));
    if (!hitsNode && !hitsLbl) {
      return { x: candidate.x, y: candidate.y };
    }
  }

  return { x: Math.round(baseX), y: Math.round(baseY) };
}
