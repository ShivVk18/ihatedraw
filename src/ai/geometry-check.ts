export interface RectBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  shape?: "rectangle" | "ellipse" | "diamond" | "text";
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
    | "collinear_edge_overlap"
    | "duplicate_edge_path"
    | "arrowhead_collision"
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

function pointStrictlyInsideShape(p: { x: number; y: number }, r: RectBox, margin = 2): boolean {
  if (r.shape === "diamond") {
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    const hw = Math.max(1, r.width / 2);
    const hh = Math.max(1, r.height / 2);
    const norm = Math.abs(p.x - cx) / hw + Math.abs(p.y - cy) / hh;
    return norm < 1 - margin / Math.min(hw, hh);
  }
  return (
    p.x > r.x + margin &&
    p.x < r.x + r.width - margin &&
    p.y > r.y + margin &&
    p.y < r.y + r.height - margin
  );
}

function distanceToSegment(
  p: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function distanceToShapeBoundary(p: { x: number; y: number }, r: RectBox): number {
  if (r.shape === "diamond") {
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    const top = { x: cx, y: r.y };
    const right = { x: r.x + r.width, y: cy };
    const bottom = { x: cx, y: r.y + r.height };
    const left = { x: r.x, y: cy };
    return Math.min(
      distanceToSegment(p, top, right),
      distanceToSegment(p, right, bottom),
      distanceToSegment(p, bottom, left),
      distanceToSegment(p, left, top),
    );
  }
  return distanceToRectBoundary(p, r);
}
function distanceToRectBoundary(p: { x: number; y: number }, r: RectBox): number {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.width));
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.height));
  if (dx > 0 || dy > 0) return Math.hypot(dx, dy);
  return Math.min(p.x - r.x, r.x + r.width - p.x, p.y - r.y, r.y + r.height - p.y);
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
    if (pointStrictlyInsideShape(startPt, src, 3)) {
      violations.push({
        kind: "arrowhead_inside_node",
        message: `Edge ${edge.id} start point is inside source node ${src.id}`,
        ids: [edge.id, src.id],
      });
    }
    if (pointStrictlyInsideShape(endPt, dst, 3)) {
      violations.push({
        kind: "arrowhead_inside_node",
        message: `Edge ${edge.id} end point is inside target node ${dst.id}`,
        ids: [edge.id, dst.id],
      });
    }

    if (distanceToShapeBoundary(startPt, src) > 8 || distanceToShapeBoundary(endPt, dst) > 8) {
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

  // 4. Global edge-to-edge checks: duplicate paths, collinear overlapping segments, stacked arrowheads
  const seenPaths = new Map<string, string>();
  for (let i = 0; i < edges.length; i++) {
    const e1 = edges[i]!;
    if (e1.points.length < 2) continue;
    const pathSig = e1.points.map((p) => `${Math.round(p.x / 2) * 2},${Math.round(p.y / 2) * 2}`).join(";");
    const dupOf = seenPaths.get(pathSig);
    if (dupOf) {
      violations.push({
        kind: "duplicate_edge_path",
        message: `Edge ${e1.id} duplicates exact path of ${dupOf}`,
        ids: [e1.id, dupOf],
      });
    } else {
      seenPaths.set(pathSig, e1.id);
    }

    const end1 = e1.points[e1.points.length - 1]!;
    for (let j = i + 1; j < edges.length; j++) {
      const e2 = edges[j]!;
      if (e2.points.length < 2) continue;
      const end2 = e2.points[e2.points.length - 1]!;

      if (e1.to === e2.to && Math.hypot(end1.x - end2.x, end1.y - end2.y) < 10) {
        violations.push({
          kind: "arrowhead_collision",
          message: `Edges ${e1.id} and ${e2.id} stack arrowheads on target ${e1.to}`,
          ids: [e1.id, e2.id],
        });
      }

      // Collinear segment overlap check (> 6px overlap)
      let foundOverlap = false;
      for (let s1 = 0; s1 < e1.points.length - 1 && !foundOverlap; s1++) {
        const a1 = e1.points[s1]!;
        const a2 = e1.points[s1 + 1]!;
        for (let s2 = 0; s2 < e2.points.length - 1 && !foundOverlap; s2++) {
          const b1 = e2.points[s2]!;
          const b2 = e2.points[s2 + 1]!;
          if (segmentsCollinearOverlap(a1, a2, b1, b2)) {
            violations.push({
              kind: "collinear_edge_overlap",
              message: `Edges ${e1.id} and ${e2.id} have overlapping collinear segments`,
              ids: [e1.id, e2.id],
            });
            foundOverlap = true;
          }
        }
      }
    }
  }

  return { valid: violations.length === 0, violations };
}

export function segmentsCollinearOverlap(
  a1: { x: number; y: number },
  a2: { x: number; y: number },
  b1: { x: number; y: number },
  b2: { x: number; y: number },
  minOverlap = 6,
): boolean {
  const aHoriz = Math.abs(a1.y - a2.y) < 2;
  const bHoriz = Math.abs(b1.y - b2.y) < 2;
  if (aHoriz && bHoriz && Math.abs(a1.y - b1.y) < 4) {
    const overlap =
      Math.min(Math.max(a1.x, a2.x), Math.max(b1.x, b2.x)) -
      Math.max(Math.min(a1.x, a2.x), Math.min(b1.x, b2.x));
    return overlap > minOverlap;
  }

  const aVert = Math.abs(a1.x - a2.x) < 2;
  const bVert = Math.abs(b1.x - b2.x) < 2;
  if (aVert && bVert && Math.abs(a1.x - b1.x) < 4) {
    const overlap =
      Math.min(Math.max(a1.y, a2.y), Math.max(b1.y, b2.y)) -
      Math.max(Math.min(a1.y, a2.y), Math.min(b1.y, b2.y));
    return overlap > minOverlap;
  }
  return false;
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
    const paddedCandidate: RectBox = {
      ...candidate,
      x: candidate.x - 8,
      y: candidate.y - 8,
      width: candidate.width + 16,
      height: candidate.height + 16,
    };
    const hitsNode = nodes.some((n) => rectsOverlap(paddedCandidate, n, 0));
    const hitsLbl = existingLabels.some((l) => rectsOverlap(candidate, l, 0));
    if (!hitsNode && !hitsLbl) {
      return { x: candidate.x, y: candidate.y };
    }
  }

  return { x: Math.round(baseX), y: Math.round(baseY) };
}
