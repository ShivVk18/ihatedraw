export interface RectBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RoutedEdgeGeometry {
  id: string;
  from: string;
  to: string;
  points: Array<{ x: number; y: number }>;
}

export interface GeometryViolation {
  kind: "node_overlap" | "edge_intersects_obstacle" | "arrowhead_inside_node" | "invalid_coords";
  message: string;
  ids: string[];
}

export interface GeometryValidationResult {
  valid: boolean;
  violations: GeometryViolation[];
}

function rectsOverlap(a: RectBox, b: RectBox, tolerance = 0): boolean {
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

/**
 * Liang-Barsky segment vs. AABB intersection test (shrunk by `margin` so boundary touches are allowed).
 */
function segmentIntersectsRect(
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
): GeometryValidationResult {
  const violations: GeometryViolation[] = [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  // 1. Valid coordinates & no node-node overlap
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    if (![a.x, a.y, a.width, a.height].every(Number.isFinite)) {
      violations.push({
        kind: "invalid_coords",
        message: `Node ${a.id} has non-finite coordinates`,
        ids: [a.id],
      });
      continue;
    }
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      if (rectsOverlap(a, b, 1)) {
        violations.push({
          kind: "node_overlap",
          message: `Nodes ${a.id} and ${b.id} overlap`,
          ids: [a.id, b.id],
        });
      }
    }
  }

  // 2. Edges: valid endpoints, no arrowheads inside nodes, no intersection with non-endpoint nodes
  for (const edge of edges) {
    const src = nodeMap.get(edge.from);
    const dst = nodeMap.get(edge.to);
    if (!src || !dst || edge.points.length < 2) {
      violations.push({
        kind: "invalid_coords",
        message: `Edge ${edge.id} has missing endpoints or insufficient points`,
        ids: [edge.id],
      });
      continue;
    }

    const startPt = edge.points[0];
    const endPt = edge.points[edge.points.length - 1];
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

    for (let s = 0; s < edge.points.length - 1; s++) {
      const p1 = edge.points[s];
      const p2 = edge.points[s + 1];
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
  }

  return { valid: violations.length === 0, violations };
}
