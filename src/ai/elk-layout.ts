import ELK from "elkjs/lib/elk.bundled.js";
import type { AIEdge, AIGenerationMode, AINode } from "./schema";
import type { RectBox, RoutedEdgeGeometry } from "./geometry-check";

export interface ElkNodeResult {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ElkLayoutOutput {
  nodes: Map<string, ElkNodeResult>;
  edgeRoutes: Map<string, Array<{ x: number; y: number }>>;
}

const DEFAULT_W = 176;
const DEFAULT_H = 68;

export function edgeKey(edge: AIEdge, index?: number): string {
  return edge.id ?? `${edge.from}->${edge.to}:${index ?? 0}`;
}

/**
 * Computes boundary attachment points (never node centers!) and an obstacle-aware
 * orthogonal route between two rectangles for immediate streaming rendering.
 */
export function computeBoundaryOrthogonalRoute(
  from: RectBox,
  to: RectBox,
  obstacles: RectBox[],
  sourcePortOffset = 0,
  targetPortOffset = 0,
): Array<{ x: number; y: number }> {
  const fromCx = from.x + from.width / 2;
  const fromCy = from.y + from.height / 2;
  const toCx = to.x + to.width / 2;
  const toCy = to.y + to.height / 2;

  const dx = toCx - fromCx;
  const dy = toCy - fromCy;

  // Vertical-dominant layout (top -> bottom or bottom -> top)
  if (Math.abs(dy) >= Math.abs(dx) * 0.45) {
    const goingDown = dy >= 0;
    const sx = Math.max(from.x + 16, Math.min(from.x + from.width - 16, fromCx + sourcePortOffset));
    const tx = Math.max(to.x + 16, Math.min(to.x + to.width - 16, toCx + targetPortOffset));
    const sy = goingDown ? from.y + from.height : from.y;
    const ty = goingDown ? to.y : to.y + to.height;

    if (Math.abs(sx - tx) < 4) {
      return [
        { x: sx, y: sy },
        { x: tx, y: ty },
      ];
    }

    let midY = (sy + ty) / 2;
    // Nudge horizontal channel if an intermediate obstacle spans midY
    const minX = Math.min(sx, tx);
    const maxX = Math.max(sx, tx);
    for (const obs of obstacles) {
      if (obs.id === from.id || obs.id === to.id) continue;
      if (obs.x + obs.width > minX && obs.x < maxX && midY >= obs.y - 8 && midY <= obs.y + obs.height + 8) {
        midY = goingDown ? Math.min(obs.y - 16, sy + 20) : Math.max(obs.y + obs.height + 16, sy - 20);
      }
    }

    return [
      { x: sx, y: sy },
      { x: sx, y: midY },
      { x: tx, y: midY },
      { x: tx, y: ty },
    ];
  }

  // Horizontal-dominant layout (left -> right or right -> left)
  const goingRight = dx >= 0;
  const sy = Math.max(from.y + 14, Math.min(from.y + from.height - 14, fromCy + sourcePortOffset));
  const ty = Math.max(to.y + 14, Math.min(to.y + to.height - 14, toCy + targetPortOffset));
  const sx = goingRight ? from.x + from.width : from.x;
  const tx = goingRight ? to.x : to.x + to.width;

  if (Math.abs(sy - ty) < 4) {
    return [
      { x: sx, y: sy },
      { x: tx, y: ty },
    ];
  }

  const midX = (sx + tx) / 2;
  return [
    { x: sx, y: sy },
    { x: midX, y: sy },
    { x: midX, y: ty },
    { x: tx, y: ty },
  ];
}

let elkInstance: InstanceType<typeof ELK> | null = null;
function getElk() {
  elkInstance ??= new ELK();
  return elkInstance;
}

/**
 * Runs ELK.js layered layout with orthogonal edge routing and crossing minimization.
 * Returns exact node coordinates and boundary-attached multi-segment edge routes.
 */
export async function layoutAndRouteWithElk(
  nodes: AINode[],
  edges: AIEdge[],
  mode: AIGenerationMode,
  origin: { x: number; y: number } = { x: 160, y: 140 },
): Promise<ElkLayoutOutput> {
  const nodeMap = new Map<string, ElkNodeResult>();
  const edgeRoutes = new Map<string, Array<{ x: number; y: number }>>();
  if (nodes.length === 0) return { nodes: nodeMap, edgeRoutes };

  const nodeIds = new Set(nodes.map((n) => n.id));
  const validEdges = edges.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to));

  const elk = getElk();
  const graph = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": mode === "mindmap" ? "RIGHT" : "DOWN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.spacing.nodeNode": "48",
      "elk.layered.spacing.nodeNodeBetweenLayers": "72",
      "elk.layered.spacing.edgeNodeBetweenLayers": "32",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "18",
      "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
    },
    children: nodes.map((n) => ({
      id: n.id,
      width: n.width ?? DEFAULT_W,
      height: n.height ?? (n.shape === "diamond" ? 92 : DEFAULT_H),
    })),
    edges: validEdges.map((e, idx) => ({
      id: edgeKey(e, idx),
      sources: [e.from],
      targets: [e.to],
    })),
  };

  const laidOut = (await elk.layout(graph)) as {
    children?: Array<{ id: string; x?: number; y?: number; width?: number; height?: number }>;
    edges?: Array<{
      id: string;
      sections?: Array<{
        startPoint: { x: number; y: number };
        endPoint: { x: number; y: number };
        bendPoints?: Array<{ x: number; y: number }>;
      }>;
    }>;
  };

  for (const child of laidOut.children ?? []) {
    nodeMap.set(child.id, {
      id: child.id,
      x: Math.round((child.x ?? 0) + origin.x),
      y: Math.round((child.y ?? 0) + origin.y),
      width: child.width ?? DEFAULT_W,
      height: child.height ?? DEFAULT_H,
    });
  }

  for (const e of laidOut.edges ?? []) {
    const section = e.sections?.[0];
    if (section) {
      const pts: Array<{ x: number; y: number }> = [
        { x: Math.round(section.startPoint.x + origin.x), y: Math.round(section.startPoint.y + origin.y) },
        ...(section.bendPoints ?? []).map((bp) => ({
          x: Math.round(bp.x + origin.x),
          y: Math.round(bp.y + origin.y),
        })),
        { x: Math.round(section.endPoint.x + origin.x), y: Math.round(section.endPoint.y + origin.y) },
      ];
      edgeRoutes.set(e.id, pts);
    }
  }

  return { nodes: nodeMap, edgeRoutes };
}

export function toGeometryCheckInputs(
  nodes: Map<string, ElkNodeResult>,
  edges: AIEdge[],
  edgeRoutes: Map<string, Array<{ x: number; y: number }>>,
): { rects: RectBox[]; routedEdges: RoutedEdgeGeometry[] } {
  const rects: RectBox[] = Array.from(nodes.values());
  const routedEdges: RoutedEdgeGeometry[] = [];
  edges.forEach((e, idx) => {
    const id = edgeKey(e, idx);
    const pts = edgeRoutes.get(id);
    if (pts && pts.length >= 2) {
      routedEdges.push({ id, from: e.from, to: e.to, points: pts });
    }
  });
  return { rects, routedEdges };
}
