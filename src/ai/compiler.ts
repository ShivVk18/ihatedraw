import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { resolveNodeColors, SKETCH_PALETTE } from "./design-tokens";
import { computeBoundaryOrthogonalRoute } from "./elk-layout";
import { placeEdgeLabelSafely, type RectBox } from "./geometry-check";
import { validateAndNormalizeGraph } from "./graph-validator";
import type { AIGenerationMode, LayoutDiagramInput, LayoutNodeInput, StructuredDiagram } from "./schema";
import { measureEdgeLabelSize, measureNodeGeometry } from "./text-measure";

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

interface PositionedNode extends LayoutNodeInput {
  x: number;
  y: number;
  width: number;
  height: number;
}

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
    strokeColor: type === "arrow" ? SKETCH_PALETTE.connector : SKETCH_PALETTE.nodeBorder,
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 0,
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
  diagram: LayoutDiagramInput | StructuredDiagram,
  mode: AIGenerationMode,
  origin: { x: number; y: number } = { x: 160, y: 140 },
): PositionedNode[] {
  const nodes: LayoutNodeInput[] = diagram.nodes;
  if (nodes.length === 0) return [];

  const sized = nodes.map((n) => {
    const m = measureNodeGeometry(n);
    return {
      node: n,
      width: n.width ?? m.width,
      height: n.height ?? m.height,
    };
  });

  const allHaveCoords = nodes.every((n) => typeof n.x === "number" && typeof n.y === "number");
  if (allHaveCoords) {
    return sized.map(({ node: n, width, height }) => ({
      ...n,
      x: (n.x ?? 0) + origin.x,
      y: (n.y ?? 0) + origin.y,
      width,
      height,
    }));
  }

  if (mode === "mindmap" && sized.length > 1) {
    const [rootItem, ...branches] = sized;
    const cx = origin.x + 320;
    const cy = origin.y + 240;
    const radius = Math.max(240, branches.length * 42);
    const positioned: PositionedNode[] = [
      {
        ...rootItem!.node,
        x: Math.round(cx - rootItem!.width / 2),
        y: Math.round(cy - rootItem!.height / 2),
        width: rootItem!.width,
        height: rootItem!.height,
      },
    ];
    branches.forEach(({ node: b, width: w, height: h }, i) => {
      const angle = (2 * Math.PI * i) / branches.length - Math.PI / 2;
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
    if (edge.from !== edge.to && adj.has(edge.from) && inDegree.has(edge.to)) {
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
    level.set(nodes[0]!.id, 0);
    queue.push(nodes[0]!.id);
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

  nodes.forEach((n, idx) => {
    if (!level.has(n.id)) level.set(n.id, Math.floor(idx / 3));
  });

  const rows = new Map<number, Array<{ node: LayoutNodeInput; width: number; height: number }>>();
  for (const item of sized) {
    const lvl = level.get(item.node.id) ?? 0;
    const arr = rows.get(lvl) ?? [];
    arr.push(item);
    rows.set(lvl, arr);
  }

  const positioned: PositionedNode[] = [];
  const sortedLevels = [...rows.keys()].sort((a, b) => a - b);
  let cursorY = origin.y;
  for (const lvl of sortedLevels) {
    const rowItems = rows.get(lvl)!;
    const rowMaxH = Math.max(...rowItems.map((r) => r.height), DEFAULT_HEIGHT);
    const totalW = rowItems.reduce((acc, r) => acc + r.width, 0) + (rowItems.length - 1) * H_GAP;
    let cursorX = origin.x + Math.max(0, 320 - totalW / 2);
    for (const { node: n, width, height } of rowItems) {
      positioned.push({
        ...n,
        x: Math.round(cursorX),
        y: Math.round(cursorY + (rowMaxH - height) / 2),
        width,
        height,
      });
      cursorX += width + H_GAP;
    }
    cursorY += rowMaxH + V_GAP;
  }

  return positioned;
}

/**
 * Compiles a validated StructuredDiagram into staged, editable Excalidraw elements.
 */
export function compileStructuredDiagram(
  diagram: LayoutDiagramInput | StructuredDiagram,
  mode: AIGenerationMode,
  origin?: { x: number; y: number },
): CompiledDiagramBatches {
  const validated = validateAndNormalizeGraph(diagram.nodes, diagram.edges, diagram.groups ?? []);
  const validatedDiagram: LayoutDiagramInput = {
    ...diagram,
    nodes: validated.nodes.map((n, i) => {
      const orig = diagram.nodes[i] as LayoutNodeInput | undefined;
      return orig && (typeof orig.x === "number" || typeof orig.width === "number")
        ? { ...n, x: orig.x, y: orig.y, width: orig.width, height: orig.height }
        : n;
    }),
    edges: validated.edges,
    groups: validated.groups,
  };
  const positioned = layoutDiagramNodes(validatedDiagram, mode, origin);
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

    const colors = resolveNodeColors(node);
    const shapeEl: Record<string, unknown> = {
      ...baseProps(shapeId, node.shape, node.x, node.y, node.width, node.height),
      strokeColor: colors.strokeColor,
      backgroundColor: colors.backgroundColor,
      fillStyle: node.fillStyle ?? "solid",
    };

    const textId = makeId("lbl");
    (shapeEl.boundElements as Array<{ id: string; type: "arrow" | "text" }>).push({
      id: textId,
      type: "text",
    });
    shapeByExId.set(shapeId, shapeEl);
    nodeElements.push(shapeEl as unknown as ExcalidrawElement);

    const measured = measureNodeGeometry(node);
    const fullText =
      measured.descriptionLines.length > 0
        ? `${measured.titleLines.join("\n")}\n${measured.descriptionLines.join("\n")}`
        : measured.titleLines.join("\n");
    const textHeight = Math.max(
      24,
      measured.titleBlockHeight +
        (measured.descriptionBlockHeight > 0 ? 6 + measured.descriptionBlockHeight : 0),
    );
    const textEl = {
      ...baseProps(
        textId,
        "text",
        node.x + measured.paddingX,
        node.y + Math.max(6, (node.height - textHeight) / 2),
        Math.max(40, node.width - measured.paddingX * 2),
        textHeight,
      ),
      strokeColor: colors.textColor,
      text: fullText,
      originalText: fullText,
      fontSize: measured.titleFontSize,
      fontFamily: measured.fontFamily,
      textAlign: "center",
      verticalAlign: "middle",
      containerId: shapeId,
      lineHeight: measured.lineHeight,
      autoResize: false,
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

  const placedLabelBoxes: RectBox[] = [];
  const pairCounts = new Map<string, number>();
  for (const e of validated.edges) {
    const key = [e.from, e.to].sort().join("--");
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
  }
  const pairSeen = new Map<string, number>();

  for (const edge of validated.edges) {
    const fromNode = nodeMap.get(edge.from);
    const toNode = nodeMap.get(edge.to);
    const fromExId = exIdMap.get(edge.from);
    const toExId = exIdMap.get(edge.to);
    if (!fromNode || !toNode || !fromExId || !toExId) continue;

    const pairKey = [edge.from, edge.to].sort().join("--");
    const totalParallel = pairCounts.get(pairKey) ?? 1;
    const pIdx = pairSeen.get(pairKey) ?? 0;
    pairSeen.set(pairKey, pIdx + 1);
    const portOffset = totalParallel > 1 ? (pIdx - (totalParallel - 1) / 2) * 24 : 0;

    const arrowId = makeId("edge");
    const absPts = computeBoundaryOrthogonalRoute(
      fromNode,
      toNode,
      allObstacles,
      portOffset,
      portOffset,
    );
    const originPt = absPts[0]!;
    const relPts = absPts.map((p) => [Math.round(p.x - originPt.x), Math.round(p.y - originPt.y)]);
    let minRx = 0;
    let minRy = 0;
    let maxRx = 0;
    let maxRy = 0;
    for (const [rx, ry] of relPts) {
      minRx = Math.min(minRx, rx);
      minRy = Math.min(minRy, ry);
      maxRx = Math.max(maxRx, rx);
      maxRy = Math.max(maxRy, ry);
    }

    const startPt = absPts[0]!;
    const endPt = absPts[absPts.length - 1]!;
    const clamp01 = (v: number) => Math.max(0, Math.min(1, Number(v.toFixed(3))));
    const startFixedPoint: [number, number] = [
      clamp01((startPt.x - fromNode.x) / Math.max(1, fromNode.width)),
      clamp01((startPt.y - fromNode.y) / Math.max(1, fromNode.height)),
    ];
    const endFixedPoint: [number, number] = [
      clamp01((endPt.x - toNode.x) / Math.max(1, toNode.width)),
      clamp01((endPt.y - toNode.y) / Math.max(1, toNode.height)),
    ];

    const arrowEl: Record<string, unknown> = {
      ...baseProps(
        arrowId,
        "arrow",
        originPt.x,
        originPt.y,
        Math.max(1, maxRx - minRx),
        Math.max(1, maxRy - minRy),
      ),
      roundness: null,
      strokeStyle: edge.style ?? "solid",
      points: relPts,
      lastCommittedPoint: null,
      startBinding: { elementId: fromExId, focus: 0, gap: 4, fixedPoint: startFixedPoint },
      endBinding: { elementId: toExId, focus: 0, gap: 4, fixedPoint: endFixedPoint },
      startArrowhead: null,
      endArrowhead: edge.endArrowhead === "none" ? null : "arrow",
      elbowed: false,
    };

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
      const lblSize = measureEdgeLabelSize(edge.label);
      const pos = placeEdgeLabelSafely(
        absPts,
        lblSize.width,
        lblSize.height,
        allObstacles,
        placedLabelBoxes,
      );
      placedLabelBoxes.push({ id: lblId, x: pos.x, y: pos.y, width: lblSize.width, height: lblSize.height });
      (arrowEl.boundElements as Array<{ id: string; type: "arrow" | "text" }>).push({
        id: lblId,
        type: "text",
      });
      labelElements.push({
        ...baseProps(lblId, "text", pos.x, pos.y, lblSize.width, lblSize.height),
        strokeColor: SKETCH_PALETTE.secondaryLabel,
        text: lblSize.lines.join("\n"),
        originalText: lblSize.lines.join("\n"),
        fontSize: 13,
        fontFamily: 2,
        textAlign: "center",
        verticalAlign: "middle",
        containerId: arrowId,
        lineHeight: 1.22,
        autoResize: false,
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
