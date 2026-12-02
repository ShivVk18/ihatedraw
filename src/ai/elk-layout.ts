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
  shape?: LayoutNodeInput["shape"];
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
  if (/\b(gateway|cdn|load\s*balancer|proxy|nginx|ingress|waf|cloudflare|edge|login\s*page|sign\s*in|signup)\b/.test(text)) {
    return "gateway";
  }
  if (/\b(redis|cache|postgres|mysql|mongo|dynamo|s3|storage|database|db|warehouse|elastic|bucket|sql|dashboard|error|failure|success|result)\b/.test(text)) {
    return "data";
  }
  if (/\b(worker|queue|kafka|rabbit|sqs|sns|pubsub|event|consumer|cron|job|async|broker)\b/.test(text)) {
    return "worker";
  }
  if (/\b(auth|bff|api\s*server|graphql|rest|controller|router)\b/.test(text)) {
    return "application";
  }
  if (node.shape === "diamond" || /\b(service|engine|processor|billing|payment|order|inventory|notification|catalog|validate|check)\b/.test(text)) {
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

    // Feedback / upward back-edge: route cleanly around the outer right or left channel
    // so it never cuts back vertically through intermediate nodes.
    if (!goingDown) {
      const bandMinY = Math.min(from.y, to.y) - 10;
      const bandMaxY = Math.max(from.y + from.height, to.y + to.height) + 10;
      const inBand = obstacles.filter(
        (obs) => obs.y + obs.height >= bandMinY && obs.y <= bandMaxY,
      );
      const outerRightX = Math.max(...inBand.map((o) => o.x + o.width), from.x + from.width, to.x + to.width) + 38;
      const outerLeftX = Math.min(...inBand.map((o) => o.x), from.x, to.x) - 38;
      const useRight = Math.abs(fromCx - outerRightX) <= Math.abs(fromCx - outerLeftX);
      const laneX = useRight ? outerRightX : outerLeftX;
      const startSideX = useRight ? from.x + from.width : from.x;
      const endSideX = useRight ? to.x + to.width : to.x;
      const startY = Math.round(fromCy + sourcePortOffset);
      const endY = Math.round(toCy + targetPortOffset);
      const outerRoute = [
        { x: startSideX, y: startY },
        { x: laneX, y: startY },
        { x: laneX, y: endY },
        { x: endSideX, y: endY },
      ];
      if (!routeHitsAnyObstacle(outerRoute, from.id, to.id, obstacles)) {
        return outerRoute;
      }
    }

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

  const hasGroups = groups.length > 0 && nodes.some((n) => n.groupId);
  // Let ELK's layered algorithm compute topological layers naturally from edges
  // without forcing nodes with matching layer tags onto the same horizontal row.
  const usePartitioning = false;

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

  // Build hierarchical children if multiple groups or mixed grouped/ungrouped nodes exist.
  // If a single outer group wraps all nodes, lay out flat with full partitioning + MODEL_ORDER
  // and compute the outer group's padded bounding box around the laid-out nodes.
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

  const singleOuterGroup =
    groupedNodes.size === 1 && topLevelNodes.length === 0
      ? groupMap.get(groupedNodes.keys().next().value!)
      : undefined;
  const useCompoundHierarchy = hasGroups && !singleOuterGroup;

  const elkChildren: Array<Record<string, unknown>> = singleOuterGroup
    ? nodes.map(makeElkNode)
    : topLevelNodes.map(makeElkNode);

  if (useCompoundHierarchy) {
    for (const [gid, members] of groupedNodes.entries()) {
      const grp = groupMap.get(gid)!;
      elkChildren.push({
        id: `__grp__${gid}`,
        layoutOptions: {
          "elk.algorithm": "layered",
          "elk.direction": isHorizontal ? "RIGHT" : "DOWN",
          "elk.padding": "[top=44,left=24,bottom=24,right=24]",
          "elk.spacing.nodeNode": "40",
          "elk.layered.spacing.nodeNodeBetweenLayers": "64",
          ...(usePartitioning ? { "elk.partitioning.activate": "true" } : {}),
        },
        labels: [{ text: grp.label, width: Math.max(80, grp.label.length * 8), height: 22 }],
        children: members.map(makeElkNode),
      });
    }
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
      "elk.hierarchyHandling": useCompoundHierarchy ? "INCLUDE_CHILDREN" : "SEPARATE_CHILDREN",
      "elk.spacing.nodeNode": "64",
      "elk.spacing.edgeNode": "36",
      "elk.spacing.edgeEdge": "22",
      "elk.layered.spacing.nodeNodeBetweenLayers": "88",
      "elk.layered.spacing.edgeNodeBetweenLayers": "36",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "22",
      "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
      ...(!useCompoundHierarchy
        ? {
            "elk.layered.cycleBreaking.strategy": "MODEL_ORDER",
            "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
          }
        : {}),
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

  const shapeMap = new Map(nodes.map((n) => [n.id, n.shape]));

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
          shape: shapeMap.get(grand.id),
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
        shape: shapeMap.get(child.id),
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

  allocateConnectorLanesAndPorts(nodeMap, validEdges, edgeRoutes);

  if (singleOuterGroup && nodeMap.size > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodeMap.values()) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + n.height);
    }
    groupBoxes.set(singleOuterGroup.id, {
      id: singleOuterGroup.id,
      label: singleOuterGroup.label,
      x: Math.round(minX - 28),
      y: Math.round(minY - 46),
      width: Math.round(maxX - minX + 56),
      height: Math.round(maxY - minY + 74),
    });
  }

  return { nodes: nodeMap, groups: groupBoxes, edgeRoutes, edgeLabels };
}

type BoundarySide = "top" | "bottom" | "left" | "right";

function detectSide(pt: { x: number; y: number }, box: RectBox): BoundarySide {
  const dTop = Math.abs(pt.y - box.y);
  const dBot = Math.abs(pt.y - (box.y + box.height));
  const dLeft = Math.abs(pt.x - box.x);
  const dRight = Math.abs(pt.x - (box.x + box.width));
  const min = Math.min(dTop, dBot, dLeft, dRight);
  if (min === dTop) return "top";
  if (min === dBot) return "bottom";
  if (min === dLeft) return "left";
  return "right";
}

/**
 * Post-ELK deterministic port separation & lane allocation:
 * 1. Separates shared-endpoint attachment points so arrowheads never stack.
 * 2. Allocates distinct horizontal/vertical lanes for parallel or collinear segments.
 */
export function allocateConnectorLanesAndPorts(
  nodes: Map<string, ElkNodeResult>,
  edges: AIEdge[],
  edgeRoutes: Map<string, Array<{ x: number; y: number }>>,
): void {
  const portBuckets = new Map<string, Array<{ rk: string; isStart: boolean; side: BoundarySide }>>();

  edges.forEach((e, idx) => {
    const rk = edgeKey(e, idx);
    const pts = edgeRoutes.get(rk);
    if (!pts || pts.length < 2) return;
    const src = nodes.get(e.from);
    const dst = nodes.get(e.to);
    if (src) {
      const side = detectSide(pts[0]!, src);
      const key = `${e.from}:${side}:start`;
      const arr = portBuckets.get(key) ?? [];
      arr.push({ rk, isStart: true, side });
      portBuckets.set(key, arr);
    }
    if (dst) {
      const side = detectSide(pts[pts.length - 1]!, dst);
      const key = `${e.to}:${side}:end`;
      const arr = portBuckets.get(key) ?? [];
      arr.push({ rk, isStart: false, side });
      portBuckets.set(key, arr);
    }
  });

  // Separate shared-endpoint ports only when ports actually collide (< 10px apart),
  // preserving ELK's obstacle-free interior segments via a local boundary jog.
  for (const [key, items] of portBuckets.entries()) {
    if (items.length <= 1) continue;
    const nodeId = key.split(":")[0]!;
    const box = nodes.get(nodeId);
    if (!box) continue;
    const side = items[0]!.side;

    const coords = items.map((item) => {
      const pts = edgeRoutes.get(item.rk)!;
      const pt = pts[item.isStart ? 0 : pts.length - 1]!;
      return side === "top" || side === "bottom" ? pt.x : pt.y;
    });
    const hasCollision = coords.some((c, i) =>
      coords.some((other, j) => i !== j && Math.abs(c - other) < 10),
    );
    if (!hasCollision) continue;

    items.forEach((item, i) => {
      const pts = edgeRoutes.get(item.rk);
      if (!pts || pts.length < 2) return;
      const frac = (i + 1) / (items.length + 1);
      const ptIdx = item.isStart ? 0 : pts.length - 1;
      const adjIdx = item.isStart ? 1 : pts.length - 2;
      const pt = pts[ptIdx]!;
      const adj = pts[adjIdx]!;

      if (side === "top" || side === "bottom") {
        const usableW = Math.max(20, box.width - 28);
        const newX = Math.round(box.x + 14 + usableW * frac);
        const oldX = pt.x;
        if (Math.abs(newX - oldX) >= 2 && Math.abs(oldX - adj.x) < 2) {
          const jogY = side === "bottom" ? pt.y + 10 : pt.y - 10;
          if (item.isStart) {
            pts.splice(1, 0, { x: newX, y: jogY }, { x: oldX, y: jogY });
          } else {
            pts.splice(pts.length - 1, 0, { x: oldX, y: jogY }, { x: newX, y: jogY });
          }
        }
        pt.x = newX;
      } else {
        const usableH = Math.max(16, box.height - 24);
        const newY = Math.round(box.y + 12 + usableH * frac);
        const oldY = pt.y;
        if (Math.abs(newY - oldY) >= 2 && Math.abs(oldY - adj.y) < 2) {
          const jogX = side === "right" ? pt.x + 10 : pt.x - 10;
          if (item.isStart) {
            pts.splice(1, 0, { x: jogX, y: newY }, { x: jogX, y: oldY });
          } else {
            pts.splice(pts.length - 1, 0, { x: jogX, y: oldY }, { x: jogX, y: newY });
          }
        }
        pt.y = newY;
      }
    });
  }

  // Allocate distinct horizontal/vertical lanes for collinear overlapping interior segments
  const hLanes: Array<{ y: number; minX: number; maxX: number }> = [];
  const vLanes: Array<{ x: number; minY: number; maxY: number }> = [];
  const allBoxes = Array.from(nodes.values());

  edges.forEach((e, idx) => {
    const rk = edgeKey(e, idx);
    const pts = edgeRoutes.get(rk);
    if (!pts || pts.length < 4) return;

    for (let s = 1; s < pts.length - 2; s++) {
      const p1 = pts[s]!;
      const p2 = pts[s + 1]!;
      if (Math.abs(p1.y - p2.y) < 2) {
        const minX = Math.min(p1.x, p2.x);
        const maxX = Math.max(p1.x, p2.x);
        let targetY = p1.y;
        let offsetStep = 0;
        while (
          offsetStep < 8 &&
          (hLanes.some(
            (l) => Math.abs(l.y - targetY) < 10 && Math.min(maxX, l.maxX) - Math.max(minX, l.minX) > 6,
          ) ||
            allBoxes.some(
              (b) =>
                b.id !== e.from &&
                b.id !== e.to &&
                maxX > b.x - 4 &&
                minX < b.x + b.width + 4 &&
                targetY >= b.y - 4 &&
                targetY <= b.y + b.height + 4,
            ))
        ) {
          offsetStep++;
          const dir = offsetStep % 2 === 1 ? 1 : -1;
          const mag = Math.ceil(offsetStep / 2) * 14;
          targetY = p1.y + dir * mag;
        }
        p1.y = targetY;
        p2.y = targetY;
        hLanes.push({ y: targetY, minX, maxX });
      } else if (Math.abs(p1.x - p2.x) < 2) {
        const minY = Math.min(p1.y, p2.y);
        const maxY = Math.max(p1.y, p2.y);
        let targetX = p1.x;
        let offsetStep = 0;
        while (
          offsetStep < 8 &&
          (vLanes.some(
            (l) => Math.abs(l.x - targetX) < 10 && Math.min(maxY, l.maxY) - Math.max(minY, l.minY) > 6,
          ) ||
            allBoxes.some(
              (b) =>
                b.id !== e.from &&
                b.id !== e.to &&
                maxY > b.y - 4 &&
                minY < b.y + b.height + 4 &&
                targetX >= b.x - 4 &&
                targetX <= b.x + b.width + 4,
            ))
        ) {
          offsetStep++;
          const dir = offsetStep % 2 === 1 ? 1 : -1;
          const mag = Math.ceil(offsetStep / 2) * 14;
          targetX = p1.x + dir * mag;
        }
        p1.x = targetX;
        p2.x = targetX;
        vLanes.push({ x: targetX, minY, maxY });
      }
    }
  });

  // Snap endpoints onto exact shape boundaries (critical for diamond rhombuses)
  // and simplify redundant collinear intermediate points.
  edges.forEach((e, idx) => {
    const rk = edgeKey(e, idx);
    const pts = edgeRoutes.get(rk);
    if (!pts || pts.length < 2) return;
    const src = nodes.get(e.from);
    const dst = nodes.get(e.to);
    if (src) snapPointToShapeBoundary(pts[0]!, detectSide(pts[0]!, src), src);
    if (dst) snapPointToShapeBoundary(pts[pts.length - 1]!, detectSide(pts[pts.length - 1]!, dst), dst);
    edgeRoutes.set(rk, simplifyOrthogonalPath(pts));
  });
}

function snapPointToShapeBoundary(
  pt: { x: number; y: number },
  side: BoundarySide,
  box: ElkNodeResult,
): void {
  if (box.shape !== "diamond") return;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const hw = Math.max(1, box.width / 2);
  const hh = Math.max(1, box.height / 2);

  if (side === "top" || side === "bottom") {
    const clampedX = Math.max(box.x + 8, Math.min(box.x + box.width - 8, pt.x));
    const normX = Math.min(1, Math.abs(clampedX - cx) / hw);
    pt.x = Math.round(clampedX);
    pt.y = Math.round(side === "bottom" ? cy + hh * (1 - normX) : cy - hh * (1 - normX));
  } else {
    const clampedY = Math.max(box.y + 8, Math.min(box.y + box.height - 8, pt.y));
    const normY = Math.min(1, Math.abs(clampedY - cy) / hh);
    pt.y = Math.round(clampedY);
    pt.x = Math.round(side === "right" ? cx + hw * (1 - normY) : cx - hw * (1 - normY));
  }
}

function simplifyOrthogonalPath(pts: Array<{ x: number; y: number }>): Array<{ x: number; y: number }> {
  if (pts.length <= 2) return pts;
  const out: Array<{ x: number; y: number }> = [pts[0]!];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = out[out.length - 1]!;
    const curr = pts[i]!;
    const next = pts[i + 1]!;
    const sameX = Math.abs(prev.x - curr.x) < 2 && Math.abs(curr.x - next.x) < 2;
    const sameY = Math.abs(prev.y - curr.y) < 2 && Math.abs(curr.y - next.y) < 2;
    const zeroLen = Math.hypot(curr.x - prev.x, curr.y - prev.y) < 2;
    if (!sameX && !sameY && !zeroLen) {
      out.push(curr);
    }
  }
  out.push(pts[pts.length - 1]!);
  return out;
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
