import ELK from "elkjs/lib/elk.bundled.js";
import type {
  AIArchitectureLayer,
  AIEdge,
  AIGenerationMode,
  AIGroup,
  LayoutNodeInput,
} from "./schema";
import { measureEdgeLabelSize, measureNodeGeometry, type MeasuredNodeGeometry } from "./text-measure";
import type { RectBox, RoutedEdgeGeometry } from "./geometry-check";

export interface ElkNodeResult {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  measured?: MeasuredNodeGeometry;
}

export interface ElkGroupBox {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ElkEdgeLabelPos {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ElkLayoutOutput {
  nodes: Map<string, ElkNodeResult>;
  groups: Map<string, ElkGroupBox>;
  edgeRoutes: Map<string, Array<{ x: number; y: number }>>;
  edgeLabels: Map<string, ElkEdgeLabelPos>;
}

export function edgeKey(edge: AIEdge, index?: number): string {
  return edge.id ?? `${edge.from}->${edge.to}:${index ?? 0}`;
}

const LAYER_PARTITION: Record<AIArchitectureLayer, number> = {
  client: 0,
  gateway: 1,
  application: 2,
  business: 3,
  worker: 4,
  data: 5,
};

/**
 * Infers architectural layer from node semantics (label + description + explicit layer).
 */
export function inferArchitectureLayer(node: LayoutNodeInput): AIArchitectureLayer | undefined {
  if (node.layer) return node.layer;
  const text = `${node.label} ${node.description ?? ""}`.toLowerCase();

  if (/\b(client|browser|web\s*app|mobile|ios|android|user|frontend|spa|ui)\b/.test(text)) {
    return "client";
  }
  if (/\b(gateway|cdn|load\s*balancer|proxy|nginx|ingress|waf|cloudflare|edge)\b/.test(text)) {
    return "gateway";
  }
  if (/\b(redis|cache|postgres|mysql|mongo|dynamo|s3|storage|database|db|warehouse|elastic|bucket|sql)\b/.test(text)) {
    return "data";
  }
  if (/\b(worker|queue|kafka|rabbit|sqs|sns|pubsub|event|consumer|cron|job|async|broker)\b/.test(text)) {
    return "worker";
  }
  if (/\b(auth|bff|api\s*server|graphql|rest|controller|router)\b/.test(text)) {
    return "application";
  }
  if (/\b(service|engine|processor|billing|payment|order|inventory|notification|catalog)\b/.test(text)) {
    return "business";
  }
  return undefined;
}

function segmentHitsBox(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  box: RectBox,
  pad = 6,
): boolean {
  const minX = Math.min(p1.x, p2.x);
  const maxX = Math.max(p1.x, p2.x);
  const minY = Math.min(p1.y, p2.y);
  const maxY = Math.max(p1.y, p2.y);
  return !(
    maxX < box.x - pad ||
    minX > box.x + box.width + pad ||
    maxY < box.y - pad ||
    minY > box.y + box.height + pad
  );
}

function routeHitsAnyObstacle(
  pts: Array<{ x: number; y: number }>,
  fromId: string,
  toId: string,
  obstacles: RectBox[],
): boolean {
  for (let i = 0; i < pts.length - 1; i++) {
    for (const obs of obstacles) {
      if (obs.id === fromId || obs.id === toId) continue;
      if (segmentHitsBox(pts[i]!, pts[i + 1]!, obs, 4)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Computes boundary attachment points (never node centers!) and an obstacle-aware
 * orthogonal route between two rectangles for immediate streaming rendering
 * and fallback repair routing.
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
    const sx = Math.max(from.x + 14, Math.min(from.x + from.width - 14, fromCx + sourcePortOffset));
    const tx = Math.max(to.x + 14, Math.min(to.x + to.width - 14, toCx + targetPortOffset));
    const sy = goingDown ? from.y + from.height : from.y;
    const ty = goingDown ? to.y : to.y + to.height;

    if (Math.abs(sx - tx) < 4) {
      const straight = [
        { x: sx, y: sy },
        { x: tx, y: ty },
      ];
      if (!routeHitsAnyObstacle(straight, from.id, to.id, obstacles)) {
        return straight;
      }
      // Detour around inline obstacle on left or right
      const blocking = obstacles.find(
        (obs) => obs.id !== from.id && obs.id !== to.id && segmentHitsBox(straight[0]!, straight[1]!, obs, 4),
      );
      if (blocking) {
        const leftX = blocking.x - 22;
        const rightX = blocking.x + blocking.width + 22;
        const detourX = Math.abs(sx - leftX) <= Math.abs(rightX - sx) ? leftX : rightX;
        const exitY = goingDown ? sy + 14 : sy - 14;
        const entryY = goingDown ? ty - 14 : ty + 14;
        return [
          { x: sx, y: sy },
          { x: sx, y: exitY },
          { x: detourX, y: exitY },
          { x: detourX, y: entryY },
          { x: tx, y: entryY },
          { x: tx, y: ty },
        ];
      }
    }

    const candidatesY: number[] = [(sy + ty) / 2];
    for (const obs of obstacles) {
      if (obs.id === from.id || obs.id === to.id) continue;
      candidatesY.push(obs.y - 18, obs.y + obs.height + 18);
    }

    for (const midY of candidatesY) {
      const candidate = [
        { x: sx, y: sy },
        { x: sx, y: midY },
        { x: tx, y: midY },
        { x: tx, y: ty },
      ];
      if (!routeHitsAnyObstacle(candidate, from.id, to.id, obstacles)) {
        return candidate;
      }
    }

    const midY = (sy + ty) / 2;
    return [
      { x: sx, y: sy },
      { x: sx, y: midY },
      { x: tx, y: midY },
      { x: tx, y: ty },
    ];
  }

  // Horizontal-dominant layout (left -> right or right -> left)
  const goingRight = dx >= 0;
  const sy = Math.max(from.y + 12, Math.min(from.y + from.height - 12, fromCy + sourcePortOffset));
  const ty = Math.max(to.y + 12, Math.min(to.y + to.height - 12, toCy + targetPortOffset));
  const sx = goingRight ? from.x + from.width : from.x;
  const tx = goingRight ? to.x : to.x + to.width;

  if (Math.abs(sy - ty) < 4) {
    const straight = [
      { x: sx, y: sy },
      { x: tx, y: ty },
    ];
    if (!routeHitsAnyObstacle(straight, from.id, to.id, obstacles)) {
      return straight;
    }
  }

  const candidatesX: number[] = [(sx + tx) / 2];
  for (const obs of obstacles) {
    if (obs.id === from.id || obs.id === to.id) continue;
    candidatesX.push(obs.x - 18, obs.x + obs.width + 18);
  }
  for (const midX of candidatesX) {
    const candidate = [
      { x: sx, y: sy },
      { x: midX, y: sy },
      { x: midX, y: ty },
      { x: tx, y: ty },
    ];
    if (!routeHitsAnyObstacle(candidate, from.id, to.id, obstacles)) {
      return candidate;
    }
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
 * Runs ELK.js hierarchical layered layout with measured node sizes,
 * semantic layer partitioning, compound group containers, port distribution,
 * and obstacle-aware orthogonal edge routing.
 */
export async function layoutAndRouteWithElk(
  nodes: LayoutNodeInput[],
  edges: AIEdge[],
  mode: AIGenerationMode,
  origin: { x: number; y: number } = { x: 160, y: 140 },
  groups: AIGroup[] = [],
): Promise<ElkLayoutOutput> {
  const nodeMap = new Map<string, ElkNodeResult>();
  const groupBoxes = new Map<string, ElkGroupBox>();
  const edgeRoutes = new Map<string, Array<{ x: number; y: number }>>();
  const edgeLabels = new Map<string, ElkEdgeLabelPos>();
  if (nodes.length === 0) {
    return { nodes: nodeMap, groups: groupBoxes, edgeRoutes, edgeLabels };
  }

  const nodeIds = new Set(nodes.map((n) => n.id));
  const validEdges = edges.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to) && e.from !== e.to);

  const isHorizontal = mode === "mindmap";
  const measuredMap = new Map<string, MeasuredNodeGeometry>();
  const sizeMap = new Map<string, { width: number; height: number }>();

  for (const n of nodes) {
    const m = measureNodeGeometry(n);
    measuredMap.set(n.id, m);
    sizeMap.set(n.id, {
      width: n.width ?? m.width,
      height: n.height ?? m.height,
    });
  }

  // Only activate layer partitioning when no compound groups are present (ELK partitioning + hierarchy can conflict)
  const hasGroups = groups.length > 0 && nodes.some((n) => n.groupId);
  const usePartitioning = !isHorizontal && !hasGroups && nodes.some((n) => inferArchitectureLayer(n) !== undefined);

  const makeElkNode = (n: LayoutNodeInput) => {
    const sz = sizeMap.get(n.id)!;
    const layer = inferArchitectureLayer(n);
    const layoutOptions: Record<string, string> = {
      "elk.portConstraints": "FREE",
    };
    if (usePartitioning && layer) {
      layoutOptions["elk.partitioning.partition"] = String(LAYER_PARTITION[layer]);
    }
    return {
      id: n.id,
      width: sz.width,
      height: sz.height,
      layoutOptions,
    };
  };

  // Build hierarchical children if groups exist
  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const groupedNodes = new Map<string, LayoutNodeInput[]>();
  const topLevelNodes: LayoutNodeInput[] = [];

  for (const n of nodes) {
    if (n.groupId && groupMap.has(n.groupId)) {
      const arr = groupedNodes.get(n.groupId) ?? [];
      arr.push(n);
      groupedNodes.set(n.groupId, arr);
    } else {
      topLevelNodes.push(n);
    }
  }

  const elkChildren: Array<Record<string, unknown>> = topLevelNodes.map(makeElkNode);
  for (const [gid, members] of groupedNodes.entries()) {
    const grp = groupMap.get(gid)!;
    elkChildren.push({
      id: `__grp__${gid}`,
      layoutOptions: {
        "elk.padding": "[top=44,left=24,bottom=24,right=24]",
        "elk.spacing.nodeNode": "40",
        "elk.layered.spacing.nodeNodeBetweenLayers": "64",
      },
      labels: [{ text: grp.label, width: Math.max(80, grp.label.length * 8), height: 22 }],
      children: members.map(makeElkNode),
    });
  }

  const elkEdges = validEdges.map((e, idx) => {
    const id = edgeKey(e, idx);
    const lblSize = e.label ? measureEdgeLabelSize(e.label) : null;
    return {
      id,
      sources: [e.from],
      targets: [e.to],
      ...(lblSize
        ? {
            labels: [
              {
                text: e.label,
                width: lblSize.width,
                height: lblSize.height,
                layoutOptions: {
                  "elk.edgeLabels.placement": "CENTER",
                },
              },
            ],
          }
        : {}),
    };
  });

  const elk = getElk();
  const graph = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": isHorizontal ? "RIGHT" : "DOWN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.hierarchyHandling": hasGroups ? "INCLUDE_CHILDREN" : "SEPARATE_CHILDREN",
      "elk.spacing.nodeNode": "56",
      "elk.spacing.edgeNode": "32",
      "elk.spacing.edgeEdge": "20",
      "elk.layered.spacing.nodeNodeBetweenLayers": "80",
      "elk.layered.spacing.edgeNodeBetweenLayers": "36",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "22",
      "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      ...(usePartitioning ? { "elk.partitioning.activate": "true" } : {}),
    },
    children: elkChildren,
    edges: elkEdges,
  };

  type ElkChildOut = {
    id: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    children?: ElkChildOut[];
  };
  type ElkEdgeOut = {
    id: string;
    container?: string;
    sections?: Array<{
      startPoint: { x: number; y: number };
      endPoint: { x: number; y: number };
      bendPoints?: Array<{ x: number; y: number }>;
    }>;
    labels?: Array<{ x?: number; y?: number; width?: number; height?: number }>;
  };

  const laidOut = (await elk.layout(graph as unknown as Parameters<typeof elk.layout>[0])) as {
    children?: ElkChildOut[];
    edges?: ElkEdgeOut[];
  };

  const groupOffsets = new Map<string, { x: number; y: number }>();

  for (const child of laidOut.children ?? []) {
    if (child.id.startsWith("__grp__")) {
      const gid = child.id.slice("__grp__".length);
      const gx = Math.round((child.x ?? 0) + origin.x);
      const gy = Math.round((child.y ?? 0) + origin.y);
      const grp = groupMap.get(gid);
      if (grp) {
        groupBoxes.set(gid, {
          id: gid,
          label: grp.label,
          x: gx,
          y: gy,
          width: Math.round(child.width ?? 240),
          height: Math.round(child.height ?? 140),
        });
      }
      groupOffsets.set(child.id, { x: gx, y: gy });
      for (const grand of child.children ?? []) {
        const sz = sizeMap.get(grand.id);
        nodeMap.set(grand.id, {
          id: grand.id,
          x: Math.round(gx + (grand.x ?? 0)),
          y: Math.round(gy + (grand.y ?? 0)),
          width: Math.round(grand.width ?? sz?.width ?? 160),
          height: Math.round(grand.height ?? sz?.height ?? 64),
          measured: measuredMap.get(grand.id),
        });
      }
    } else {
      const sz = sizeMap.get(child.id);
      nodeMap.set(child.id, {
        id: child.id,
        x: Math.round((child.x ?? 0) + origin.x),
        y: Math.round((child.y ?? 0) + origin.y),
        width: Math.round(child.width ?? sz?.width ?? 160),
        height: Math.round(child.height ?? sz?.height ?? 64),
        measured: measuredMap.get(child.id),
      });
    }
  }

  for (const e of laidOut.edges ?? []) {
    const containerOffset =
      e.container && groupOffsets.has(e.container) ? groupOffsets.get(e.container)! : origin;
    const section = e.sections?.[0];
    if (section) {
      const pts: Array<{ x: number; y: number }> = [
        {
          x: Math.round(section.startPoint.x + containerOffset.x),
          y: Math.round(section.startPoint.y + containerOffset.y),
        },
        ...(section.bendPoints ?? []).map((bp) => ({
          x: Math.round(bp.x + containerOffset.x),
          y: Math.round(bp.y + containerOffset.y),
        })),
        {
          x: Math.round(section.endPoint.x + containerOffset.x),
          y: Math.round(section.endPoint.y + containerOffset.y),
        },
      ];
      edgeRoutes.set(e.id, pts);
    }

    const lbl = e.labels?.[0];
    if (lbl && typeof lbl.x === "number" && typeof lbl.y === "number") {
      edgeLabels.set(e.id, {
        x: Math.round(lbl.x + containerOffset.x),
        y: Math.round(lbl.y + containerOffset.y),
        width: Math.round(lbl.width ?? 72),
        height: Math.round(lbl.height ?? 24),
      });
    }
  }

  return { nodes: nodeMap, groups: groupBoxes, edgeRoutes, edgeLabels };
}

export function toGeometryCheckInputs(
  nodes: Map<string, ElkNodeResult>,
  edges: AIEdge[],
  edgeRoutes: Map<string, Array<{ x: number; y: number }>>,
  edgeLabels?: Map<string, ElkEdgeLabelPos>,
): { rects: RectBox[]; routedEdges: RoutedEdgeGeometry[] } {
  const rects: RectBox[] = Array.from(nodes.values());
  const routedEdges: RoutedEdgeGeometry[] = [];
  edges.forEach((e, idx) => {
    const id = edgeKey(e, idx);
    const pts = edgeRoutes.get(id);
    if (pts && pts.length >= 2) {
      const lbl = edgeLabels?.get(id);
      routedEdges.push({
        id,
        from: e.from,
        to: e.to,
        points: pts,
        labelBox: lbl ? { id: `${id}_lbl`, ...lbl } : undefined,
      });
    }
  });
  return { rects, routedEdges };
}
