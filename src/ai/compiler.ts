import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { computeBoundaryOrthogonalRoute } from "./elk-layout";
import type { AIGenerationMode, AINode, StructuredDiagram } from "./schema";

export type AIStage =
  | "idle"
  | "understanding"
  | "structuring"
  | "layout"
  | "nodes"
  | "connectors"
  | "labels"
  | "finalizing"
  | "done"
  | "error"
  | "cancelled";

export interface CompiledDiagramBatches {
  nodeElements: ExcalidrawElement[];
  connectorElements: ExcalidrawElement[];
  labelElements: ExcalidrawElement[];
  allElements: ExcalidrawElement[];
}

interface PositionedNode extends AINode {
  x: number;
  y: number;
  width: number;
  height: number;
}

const DEFAULT_WIDTH = 176;
const DEFAULT_HEIGHT = 68;
const H_GAP = 64;
const V_GAP = 72;

function makeId(prefix: string): string {
  return `ai_${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function baseProps(id: string, type: string, x: number, y: number, width: number, height: number) {
  return {
    id,
    type,
    x,
    y,
    width,
    height,
    angle: 0,
    strokeColor: "#1f1d1a",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [] as string[],
    frameId: null,
    index: null,
    roundness: { type: 3 },
    seed: Math.floor(Math.random() * 2_000_000_000),
    version: 1,
    versionNonce: Math.floor(Math.random() * 2_000_000_000),
    isDeleted: false,
    boundElements: [] as Array<{ id: string; type: "arrow" | "text" }>,
    updated: Date.now(),
    link: null,
    locked: false,
  };
}

/**
 * Computes clean non-overlapping positions when the AI omits coordinates
 * or uses mindmap / flowchart layouts.
 */
export function layoutDiagramNodes(
  diagram: StructuredDiagram,
  mode: AIGenerationMode,
  origin: { x: number; y: number } = { x: 160, y: 140 },
): PositionedNode[] {
  const nodes = diagram.nodes;
  if (nodes.length === 0) return [];

  const allHaveCoords = nodes.every((n) => typeof n.x === "number" && typeof n.y === "number");
  if (allHaveCoords) {
    return nodes.map((n) => ({
      ...n,
      x: (n.x ?? 0) + origin.x,
      y: (n.y ?? 0) + origin.y,
      width: n.width ?? DEFAULT_WIDTH,
      height: n.height ?? (n.shape === "diamond" ? 92 : DEFAULT_HEIGHT),
    }));
  }

  if (mode === "mindmap" && nodes.length > 1) {
    const [root, ...branches] = nodes;
    const cx = origin.x + 320;
    const cy = origin.y + 240;
    const radius = Math.max(220, branches.length * 36);
    const positioned: PositionedNode[] = [
      {
        ...root,
        x: cx - DEFAULT_WIDTH / 2,
        y: cy - DEFAULT_HEIGHT / 2,
        width: root.width ?? DEFAULT_WIDTH,
        height: root.height ?? DEFAULT_HEIGHT,
      },
    ];
    branches.forEach((b, i) => {
      const angle = (2 * Math.PI * i) / branches.length - Math.PI / 2;
      const w = b.width ?? 160;
      const h = b.height ?? 58;
      positioned.push({
        ...b,
        x: Math.round(cx + Math.cos(angle) * radius - w / 2),
        y: Math.round(cy + Math.sin(angle) * radius - h / 2),
        width: w,
        height: h,
      });
    });
    return positioned;
  }

  // Layered BFS layout for flowcharts / diagrams, or tidy grid if disconnected.
  const inDegree = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  const adj = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const edge of diagram.edges) {
    if (adj.has(edge.from) && inDegree.has(edge.to)) {
      adj.get(edge.from)!.push(edge.to);
      inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
    }
  }

  const level = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0) {
      level.set(n.id, 0);
      queue.push(n.id);
    }
  }
  if (queue.length === 0) {
    level.set(nodes[0].id, 0);
    queue.push(nodes[0].id);
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const nextLvl = (level.get(curr) ?? 0) + 1;
    for (const nxt of adj.get(curr) ?? []) {
      if (!level.has(nxt)) {
        level.set(nxt, nextLvl);
        queue.push(nxt);
      }
    }
  }

  // Assign any remaining unvisited nodes sequentially.
  nodes.forEach((n, idx) => {
    if (!level.has(n.id)) level.set(n.id, Math.floor(idx / 3));
  });

  const rows = new Map<number, AINode[]>();
  for (const n of nodes) {
    const lvl = level.get(n.id) ?? 0;
    const arr = rows.get(lvl) ?? [];
    arr.push(n);
    rows.set(lvl, arr);
  }

  const positioned: PositionedNode[] = [];
  const sortedLevels = [...rows.keys()].sort((a, b) => a - b);
  for (const lvl of sortedLevels) {
    const rowNodes = rows.get(lvl)!;
    const totalW = rowNodes.length * DEFAULT_WIDTH + (rowNodes.length - 1) * H_GAP;
    const startX = origin.x + Math.max(0, 320 - totalW / 2);
    rowNodes.forEach((n, colIdx) => {
      const w = n.width ?? DEFAULT_WIDTH;
      const h = n.height ?? (n.shape === "diamond" ? 92 : DEFAULT_HEIGHT);
      positioned.push({
        ...n,
        x: Math.round(startX + colIdx * (DEFAULT_WIDTH + H_GAP)),
        y: Math.round(origin.y + lvl * (DEFAULT_HEIGHT + V_GAP)),
        width: w,
        height: h,
      });
    });
  }

  return positioned;
}

/**
 * Compiles a validated StructuredDiagram into staged, editable Excalidraw elements.
 */
export function compileStructuredDiagram(
  diagram: StructuredDiagram,
  mode: AIGenerationMode,
  origin?: { x: number; y: number },
): CompiledDiagramBatches {
  const positioned = layoutDiagramNodes(diagram, mode, origin);
  const nodeMap = new Map<string, PositionedNode>();
  const exIdMap = new Map<string, string>();
  const shapeByExId = new Map<string, Record<string, unknown>>();

  const nodeElements: ExcalidrawElement[] = [];
  const labelElements: ExcalidrawElement[] = [];
  const connectorElements: ExcalidrawElement[] = [];

  for (const node of positioned) {
    nodeMap.set(node.id, node);
    const shapeId = makeId("node");
    exIdMap.set(node.id, shapeId);

    if (node.shape === "text") {
      const textEl = {
        ...baseProps(shapeId, "text", node.x, node.y, node.width, 32),
        strokeColor: node.strokeColor ?? "#1f1d1a",
        text: node.label,
        originalText: node.label,
        fontSize: 18,
        fontFamily: 2,
        textAlign: "left",
        verticalAlign: "top",
        containerId: null,
        lineHeight: 1.25,
        autoResize: true,
      } as unknown as ExcalidrawElement;
      labelElements.push(textEl);
      continue;
    }

    const shapeEl: Record<string, unknown> = {
      ...baseProps(shapeId, node.shape, node.x, node.y, node.width, node.height),
      strokeColor: node.strokeColor ?? "#1f1d1a",
      backgroundColor: node.backgroundColor ?? "#f7e6de",
      fillStyle: node.fillStyle ?? "solid",
    };

    const textId = makeId("lbl");
    (shapeEl.boundElements as Array<{ id: string; type: "arrow" | "text" }>).push({
      id: textId,
      type: "text",
    });
    shapeByExId.set(shapeId, shapeEl);
    nodeElements.push(shapeEl as unknown as ExcalidrawElement);

    const textHeight = 24;
    const textEl = {
      ...baseProps(
        textId,
        "text",
        node.x + 12,
        node.y + Math.max(8, (node.height - textHeight) / 2),
        Math.max(40, node.width - 24),
        textHeight,
      ),
      strokeColor: node.strokeColor ?? "#1f1d1a",
      text: node.label,
      originalText: node.label,
      fontSize: 15,
      fontFamily: 2,
      textAlign: "center",
      verticalAlign: "middle",
      containerId: shapeId,
      lineHeight: 1.25,
      autoResize: true,
    } as unknown as ExcalidrawElement;
    labelElements.push(textEl);
  }

  const allObstacles = positioned.map((n) => ({
    id: n.id,
    x: n.x,
    y: n.y,
    width: n.width,
    height: n.height,
  }));

  for (const edge of diagram.edges) {
    const fromNode = nodeMap.get(edge.from);
    const toNode = nodeMap.get(edge.to);
    const fromExId = exIdMap.get(edge.from);
    const toExId = exIdMap.get(edge.to);
    if (!fromNode || !toNode || !fromExId || !toExId) continue;

    const arrowId = makeId("edge");
    const absPts = computeBoundaryOrthogonalRoute(fromNode, toNode, allObstacles);
    const originPt = absPts[0];
    const relPts = absPts.map((p) => [Math.round(p.x - originPt.x), Math.round(p.y - originPt.y)]);
    let maxRx = 1;
    let maxRy = 1;
    for (const [rx, ry] of relPts) {
      maxRx = Math.max(maxRx, Math.abs(rx));
      maxRy = Math.max(maxRy, Math.abs(ry));
    }

    const arrowEl: Record<string, unknown> = {
      ...baseProps(arrowId, "arrow", originPt.x, originPt.y, maxRx, maxRy),
      strokeStyle: edge.style ?? "solid",
      points: relPts,
      lastCommittedPoint: null,
      startBinding: { elementId: fromExId, focus: 0, gap: 4 },
      endBinding: { elementId: toExId, focus: 0, gap: 4 },
      startArrowhead: null,
      endArrowhead: edge.endArrowhead === "none" ? null : "arrow",
      elbowed: relPts.length > 2,
    };

    const midIdx = Math.floor(absPts.length / 2);
    const mp1 = absPts[Math.max(0, midIdx - 1)];
    const mp2 = absPts[Math.min(absPts.length - 1, midIdx)];
    const sx = mp1.x;
    const sy = mp1.y;
    const dx = mp2.x - mp1.x;
    const dy = mp2.y - mp1.y;

    const fromShape = shapeByExId.get(fromExId);
    const toShape = shapeByExId.get(toExId);
    if (fromShape) {
      (fromShape.boundElements as Array<{ id: string; type: "arrow" | "text" }>).push({
        id: arrowId,
        type: "arrow",
      });
    }
    if (toShape) {
      (toShape.boundElements as Array<{ id: string; type: "arrow" | "text" }>).push({
        id: arrowId,
        type: "arrow",
      });
    }

    if (edge.label) {
      const lblId = makeId("elbl");
      (arrowEl.boundElements as Array<{ id: string; type: "arrow" | "text" }>).push({
        id: lblId,
        type: "text",
      });
      labelElements.push({
        ...baseProps(lblId, "text", sx + dx / 2 - 36, sy + dy / 2 - 12, 72, 22),
        text: edge.label,
        originalText: edge.label,
        fontSize: 13,
        fontFamily: 2,
        textAlign: "center",
        verticalAlign: "middle",
        containerId: arrowId,
        lineHeight: 1.2,
        autoResize: true,
      } as unknown as ExcalidrawElement);
    }

    connectorElements.push(arrowEl as unknown as ExcalidrawElement);
  }

  return {
    nodeElements,
    connectorElements,
    labelElements,
    allElements: [...nodeElements, ...connectorElements, ...labelElements],
  };
}

export function summarizeElementsForAI(elements: readonly ExcalidrawElement[]): string {
  const visible = elements.filter((el) => !el.isDeleted);
  if (visible.length === 0) return "No elements selected.";
  return visible
    .slice(0, 30)
    .map((el) => {
      const text = "text" in el && typeof el.text === "string" ? ` text="${el.text}"` : "";
      return `- ${el.type} (id=${el.id}, x=${Math.round(el.x)}, y=${Math.round(el.y)}, w=${Math.round(el.width)}, h=${Math.round(el.height)}${text})`;
    })
    .join("\n");
}
