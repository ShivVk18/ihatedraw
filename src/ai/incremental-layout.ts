import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { createDiagramId } from "./diagram-placement";
import { layoutDiagramNodes } from "./compiler";
import { resolveNodeColors, SKETCH_PALETTE } from "./design-tokens";
import {
  computeBoundaryOrthogonalRoute,
  edgeKey,
  layoutAndRouteWithElk,
  toGeometryCheckInputs,
  type ElkEdgeLabelPos,
  type ElkGroupBox,
} from "./elk-layout";
import { placeEdgeLabelSafely, validateDiagramGeometry } from "./geometry-check";
import type { AIEdge, AIGenerationMode, AIGroup, LayoutNodeInput } from "./schema";
import { measureEdgeLabelSize, measureNodeGeometry, type MeasuredNodeGeometry } from "./text-measure";

export interface PositionedAINode extends LayoutNodeInput {
  x: number;
  y: number;
  width: number;
  height: number;
  exShapeId: string;
  exLabelId?: string;
  measured?: MeasuredNodeGeometry;
}

const DEFAULT_W = 176;
const DEFAULT_H = 68;
const PAD_X = 56;
const PAD_Y = 56;

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  pad = 24,
): boolean {
  return !(
    a.x + a.width + pad <= b.x ||
    b.x + b.width + pad <= a.x ||
    a.y + a.height + pad <= b.y ||
    b.y + b.height + pad <= a.y
  );
}

export class IncrementalLayoutCoordinator {
  private readonly nodes = new Map<string, PositionedAINode>();
  private readonly groups = new Map<string, AIGroup>();
  private readonly edges: AIEdge[] = [];
  private readonly pendingEdges: AIEdge[] = [];
  private readonly seenEdges = new Set<string>();
  private readonly origin: { x: number; y: number };
  readonly diagramId: string;

  constructor(
    origin: { x: number; y: number } = { x: 160, y: 140 },
    diagramId: string = createDiagramId(),
  ) {
    this.origin = origin;
    this.diagramId = diagramId;
  }

  addGroup(group: AIGroup): void {
    const id = group.id?.trim();
    const label = group.label?.trim();
    if (!id || !label || this.groups.has(id)) return;
    this.groups.set(id, { ...group, id, label });
  }

  getAllGroups(): AIGroup[] {
    return Array.from(this.groups.values());
  }

  getNode(id: string): PositionedAINode | undefined {
    return this.nodes.get(id);
  }

  getAllNodes(): PositionedAINode[] {
    return Array.from(this.nodes.values());
  }

  getAllEdges(): AIEdge[] {
    return [...this.edges];
  }

  getPendingEdgeCount(): number {
    return this.pendingEdges.length;
  }

  /**
   * Adds a node with a collision-free provisional position and releases any
   * pending edges whose both endpoints now exist.
   */
  addNode(node: LayoutNodeInput): { positioned: PositionedAINode; readyEdges: AIEdge[] } | null {
    const id = node.id?.trim();
    const label = node.label?.trim();
    if (!id || !label || this.nodes.has(id)) return null;

    const measured = measureNodeGeometry(node);
    const w = node.width ?? measured.width;
    const h = node.height ?? measured.height;

    let x = typeof node.x === "number" ? node.x + this.origin.x : this.origin.x;
    let y = typeof node.y === "number" ? node.y + this.origin.y : this.origin.y;

    if (typeof node.x !== "number" || typeof node.y !== "number") {
      const idx = this.nodes.size;
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      x = this.origin.x + col * (Math.max(DEFAULT_W, w) + PAD_X);
      y = this.origin.y + row * (Math.max(DEFAULT_H, h) + PAD_Y);
    }

    // Resolve any collision against already-placed nodes.
    let guard = 0;
    while (
      guard < 60 &&
      Array.from(this.nodes.values()).some((other) => boxesOverlap({ x, y, width: w, height: h }, other))
    ) {
      x += w + PAD_X;
      if (x > this.origin.x + 3 * (w + PAD_X)) {
        x = this.origin.x;
        y += h + PAD_Y;
      }
      guard += 1;
    }

    const positioned: PositionedAINode = {
      ...node,
      id,
      label,
      description: node.description?.trim() || undefined,
      x: Math.round(x),
      y: Math.round(y),
      width: w,
      height: h,
      measured,
      exShapeId: `${this.diagramId}_node_${id}_${Math.random().toString(36).slice(2, 6)}`,
      exLabelId:
        node.shape === "text"
          ? undefined
          : `${this.diagramId}_lbl_${id}_${Math.random().toString(36).slice(2, 6)}`,
    };
    this.nodes.set(id, positioned);

    // Check if any pending edges now have both endpoints.
    const readyEdges: AIEdge[] = [];
    for (let i = this.pendingEdges.length - 1; i >= 0; i--) {
      const pe = this.pendingEdges[i]!;
      if (this.nodes.has(pe.from) && this.nodes.has(pe.to)) {
        this.pendingEdges.splice(i, 1);
        this.edges.push(pe);
        readyEdges.unshift(pe);
      }
    }

    return { positioned, readyEdges };
  }

  /**
   * Registers an edge. Rejects self-loops and duplicate relationships.
   * If either endpoint is missing, buffers it in `pendingEdges`
   * so broken connectors are never created.
   */
  addEdge(edge: AIEdge): boolean {
    if (edge.from === edge.to) return false;
    const relKey = `${edge.from}->${edge.to}::${edge.label?.trim().toLowerCase() ?? ""}`;
    if (this.seenEdges.has(relKey)) return false;
    this.seenEdges.add(relKey);

    if (this.nodes.has(edge.from) && this.nodes.has(edge.to)) {
      this.edges.push(edge);
      return true;
    }
    this.pendingEdges.push(edge);
    return false;
  }

  /**
   * Computes final clean graph positions for layout reconciliation.
   */
  reconcileFinalLayout(
    mode: AIGenerationMode,
  ): Map<string, { x: number; y: number; width: number; height: number }> {
    const nodeList = this.getAllNodes().map((n) => ({
      ...n,
      x: undefined,
      y: undefined,
    }));
    const laidOut = layoutDiagramNodes(
      { nodes: nodeList, edges: this.edges },
      mode,
      this.origin,
    );

    const updates = new Map<string, { x: number; y: number; width: number; height: number }>();
    for (const item of laidOut) {
      const existing = this.nodes.get(item.id);
      if (existing) {
        existing.x = item.x;
        existing.y = item.y;
        existing.width = item.width;
        existing.height = item.height;
      }
      updates.set(item.id, {
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
      });
    }
    return updates;
  }

  /**
   * Runs ELK.js layered layout + orthogonal edge routing and returns both
   * updated node positions and exact multi-segment boundary-attached edge routes.
   */
  async reconcileFinalLayoutWithElk(mode: AIGenerationMode): Promise<{
    nodeUpdates: Map<string, { x: number; y: number; width: number; height: number }>;
    groupBoxes: Map<string, ElkGroupBox>;
    edgeRoutes: Map<string, Array<{ x: number; y: number }>>;
    edgeLabels: Map<string, ElkEdgeLabelPos>;
  }> {
    const nodeList = this.getAllNodes().map((n) => ({
      ...n,
      x: undefined,
      y: undefined,
    }));
    const elkOut = await layoutAndRouteWithElk(
      nodeList,
      this.edges,
      mode,
      this.origin,
      this.getAllGroups(),
    );

    // Validate & repair any remaining edge-node intersections
    const { rects, routedEdges } = toGeometryCheckInputs(
      elkOut.nodes,
      this.edges,
      elkOut.edgeRoutes,
      elkOut.edgeLabels,
    );
    const check = validateDiagramGeometry(rects, routedEdges);
    if (!check.valid) {
      const badEdgeIds = new Set(
        check.violations
          .filter(
            (v) =>
              v.kind === "edge_intersects_obstacle" ||
              v.kind === "arrowhead_inside_node" ||
              v.kind === "invalid_connector_path",
          )
          .map((v) => v.ids[0]!),
      );
      this.edges.forEach((e, idx) => {
        const rk = edgeKey(e, idx);
        if (!badEdgeIds.has(rk)) return;
        const fromBox = elkOut.nodes.get(e.from);
        const toBox = elkOut.nodes.get(e.to);
        if (fromBox && toBox) {
          elkOut.edgeRoutes.set(rk, computeBoundaryOrthogonalRoute(fromBox, toBox, rects));
        }
      });
    }

    const nodeUpdates = new Map<string, { x: number; y: number; width: number; height: number }>();
    for (const [id, pos] of elkOut.nodes.entries()) {
      const existing = this.nodes.get(id);
      if (existing) {
        existing.x = pos.x;
        existing.y = pos.y;
        existing.width = pos.width;
        existing.height = pos.height;
      }
      nodeUpdates.set(id, { x: pos.x, y: pos.y, width: pos.width, height: pos.height });
    }
    return {
      nodeUpdates,
      groupBoxes: elkOut.groups,
      edgeRoutes: elkOut.edgeRoutes,
      edgeLabels: elkOut.edgeLabels,
    };
  }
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

export function compileNodeElements(
  node: PositionedAINode,
  diagramId?: string,
): {
  shapeEl: ExcalidrawElement | null;
  labelEl: ExcalidrawElement;
} {
  const groupIds = diagramId ? [diagramId] : [];
  const customData = diagramId ? { diagramId } : undefined;
  if (node.shape === "text") {
    const labelEl = {
      ...baseProps(node.exShapeId, "text", node.x, node.y, node.width, 32),
      groupIds,
      customData,
      strokeColor: node.strokeColor ?? "#2B2A28",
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
    return { shapeEl: null, labelEl };
  }

  const colors = resolveNodeColors(node);
  const shapeEl = {
    ...baseProps(node.exShapeId, node.shape, node.x, node.y, node.width, node.height),
    groupIds,
    customData,
    strokeColor: colors.strokeColor,
    backgroundColor: colors.backgroundColor,
    fillStyle: node.fillStyle ?? "solid",
    boundElements: node.exLabelId ? [{ id: node.exLabelId, type: "text" as const }] : [],
  } as unknown as ExcalidrawElement;

  const measured = node.measured ?? measureNodeGeometry(node);
  const fullText =
    measured.descriptionLines.length > 0
      ? `${measured.titleLines.join("\n")}\n${measured.descriptionLines.join("\n")}`
      : measured.titleLines.join("\n");
  const textHeight = Math.max(
    24,
    measured.titleBlockHeight +
      (measured.descriptionBlockHeight > 0 ? 6 + measured.descriptionBlockHeight : 0),
  );
  const labelEl = {
    ...baseProps(
      node.exLabelId ?? `ai_lbl_${node.id}`,
      "text",
      node.x + measured.paddingX,
      node.y + Math.max(6, (node.height - textHeight) / 2),
      Math.max(40, node.width - measured.paddingX * 2),
      textHeight,
    ),
    groupIds,
    customData,
    strokeColor: colors.textColor,
    text: fullText,
    originalText: fullText,
    fontSize: measured.titleFontSize,
    fontFamily: measured.fontFamily,
    textAlign: "center",
    verticalAlign: "middle",
    containerId: node.exShapeId,
    lineHeight: measured.lineHeight,
    autoResize: false,
  } as unknown as ExcalidrawElement;

  return { shapeEl, labelEl };
}

export function compileGroupContainerElements(
  group: ElkGroupBox,
  diagramId?: string,
): ExcalidrawElement[] {
  const prefix = diagramId ? `${diagramId}_` : "ai_";
  const boxId = `${prefix}grp_${group.id}`;
  const lblId = `${prefix}grplbl_${group.id}`;
  const groupIds = diagramId ? [diagramId] : [];
  const customData = diagramId ? { diagramId } : undefined;
  const box = {
    ...baseProps(boxId, "rectangle", group.x, group.y, group.width, group.height),
    groupIds,
    customData,
    strokeColor: SKETCH_PALETTE.groupBorder,
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeStyle: "dashed",
    strokeWidth: 1,
    opacity: 100,
  } as unknown as ExcalidrawElement;

  const title = {
    ...baseProps(lblId, "text", group.x + 14, group.y + 10, Math.max(80, group.width - 28), 22),
    groupIds,
    customData,
    roundness: null,
    strokeColor: SKETCH_PALETTE.secondaryLabel,
    text: group.label,
    originalText: group.label,
    fontSize: 13,
    fontFamily: 2,
    textAlign: "left",
    verticalAlign: "top",
    containerId: null,
    lineHeight: 1.2,
    autoResize: true,
  } as unknown as ExcalidrawElement;

  return [box, title];
}

export function compileEdgeElements(
  edge: AIEdge,
  fromNode: PositionedAINode,
  toNode: PositionedAINode,
  obstacles: PositionedAINode[] = [],
  routedPoints?: Array<{ x: number; y: number }>,
  edgeIndex = 0,
  diagramId?: string,
): { arrowEl: ExcalidrawElement; labelEl: ExcalidrawElement | null; routeKey: string } {
  const routeKey = edgeKey(edge, edgeIndex);
  const prefix = diagramId ? `${diagramId}_` : "ai_";
  const groupIds = diagramId ? [diagramId] : [];
  const arrowId = `${prefix}edge_${edge.from}_${edge.to}_${Math.random().toString(36).slice(2, 6)}`;

  const absPts =
    routedPoints && routedPoints.length >= 2
      ? routedPoints
      : computeBoundaryOrthogonalRoute(fromNode, toNode, obstacles);

  const originPt = absPts[0];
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

  const lblId = edge.label ? `${prefix}elbl_${edge.from}_${edge.to}_${Math.random().toString(36).slice(2, 6)}` : null;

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

  const arrowEl = {
    ...baseProps(
      arrowId,
      "arrow",
      originPt.x,
      originPt.y,
      Math.max(1, maxRx - minRx),
      Math.max(1, maxRy - minRy),
    ),
    groupIds,
    roundness: null,
    strokeStyle: edge.style ?? "solid",
    points: relPts,
    lastCommittedPoint: null,
    startBinding: { elementId: fromNode.exShapeId, focus: 0, gap: 4, fixedPoint: startFixedPoint },
    endBinding: { elementId: toNode.exShapeId, focus: 0, gap: 4, fixedPoint: endFixedPoint },
    startArrowhead: null,
    endArrowhead: edge.endArrowhead === "none" ? null : "arrow",
    elbowed: false,
    boundElements: lblId ? [{ id: lblId, type: "text" as const }] : [],
    customData: diagramId ? { routeKey, diagramId } : { routeKey },
  } as unknown as ExcalidrawElement;

  const lblSize = edge.label ? measureEdgeLabelSize(edge.label) : null;
  const labelPos =
    edge.label && lblSize
      ? placeEdgeLabelSafely(absPts, lblSize.width, lblSize.height, obstacles, [])
      : null;

  const labelEl =
    edge.label && lblId && lblSize && labelPos
      ? ({
          ...baseProps(lblId, "text", labelPos.x, labelPos.y, lblSize.width, lblSize.height),
          groupIds,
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
          customData: diagramId ? { routeKey, diagramId } : { routeKey },
        } as unknown as ExcalidrawElement)
      : null;

  return { arrowEl, labelEl, routeKey };
}
