import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { layoutDiagramNodes } from "./compiler";
import type { AIEdge, AIGenerationMode, AINode } from "./schema";

export interface PositionedAINode extends AINode {
  x: number;
  y: number;
  width: number;
  height: number;
  exShapeId: string;
  exLabelId?: string;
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
  private readonly edges: AIEdge[] = [];
  private readonly pendingEdges: AIEdge[] = [];
  private readonly origin: { x: number; y: number };

  constructor(origin: { x: number; y: number } = { x: 160, y: 140 }) {
    this.origin = origin;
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
  addNode(node: AINode): { positioned: PositionedAINode; readyEdges: AIEdge[] } | null {
    if (this.nodes.has(node.id)) return null;

    const w = node.width ?? DEFAULT_W;
    const h = node.height ?? (node.shape === "diamond" ? 92 : DEFAULT_H);

    let x = typeof node.x === "number" ? node.x + this.origin.x : this.origin.x;
    let y = typeof node.y === "number" ? node.y + this.origin.y : this.origin.y;

    if (typeof node.x !== "number" || typeof node.y !== "number") {
      const idx = this.nodes.size;
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      x = this.origin.x + col * (DEFAULT_W + PAD_X);
      y = this.origin.y + row * (DEFAULT_H + PAD_Y);
    }

    // Resolve any collision against already-placed nodes.
    let guard = 0;
    while (
      guard < 40 &&
      Array.from(this.nodes.values()).some((other) => boxesOverlap({ x, y, width: w, height: h }, other))
    ) {
      x += DEFAULT_W + PAD_X;
      if (x > this.origin.x + 3 * (DEFAULT_W + PAD_X)) {
        x = this.origin.x;
        y += DEFAULT_H + PAD_Y;
      }
      guard += 1;
    }

    const positioned: PositionedAINode = {
      ...node,
      x: Math.round(x),
      y: Math.round(y),
      width: w,
      height: h,
      exShapeId: `ai_node_${node.id}_${Math.random().toString(36).slice(2, 6)}`,
      exLabelId: node.shape === "text" ? undefined : `ai_lbl_${node.id}_${Math.random().toString(36).slice(2, 6)}`,
    };
    this.nodes.set(node.id, positioned);

    // Check if any pending edges now have both endpoints.
    const readyEdges: AIEdge[] = [];
    for (let i = this.pendingEdges.length - 1; i >= 0; i--) {
      const pe = this.pendingEdges[i];
      if (this.nodes.has(pe.from) && this.nodes.has(pe.to)) {
        this.pendingEdges.splice(i, 1);
        this.edges.push(pe);
        readyEdges.unshift(pe);
      }
    }

    return { positioned, readyEdges };
  }

  /**
   * Registers an edge. If either endpoint is missing, buffers it in `pendingEdges`
   * so broken connectors are never created.
   */
  addEdge(edge: AIEdge): boolean {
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
    strokeColor: "#2B2A28",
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

export function compileNodeElements(node: PositionedAINode): {
  shapeEl: ExcalidrawElement | null;
  labelEl: ExcalidrawElement;
} {
  if (node.shape === "text") {
    const labelEl = {
      ...baseProps(node.exShapeId, "text", node.x, node.y, node.width, 32),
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

  const shapeEl = {
    ...baseProps(node.exShapeId, node.shape, node.x, node.y, node.width, node.height),
    strokeColor: node.strokeColor ?? "#2B2A28",
    backgroundColor: node.backgroundColor ?? "#FFFFFF",
    fillStyle: node.fillStyle ?? "solid",
    boundElements: node.exLabelId ? [{ id: node.exLabelId, type: "text" as const }] : [],
  } as unknown as ExcalidrawElement;

  const textHeight = 24;
  const labelEl = {
    ...baseProps(
      node.exLabelId ?? `ai_lbl_${node.id}`,
      "text",
      node.x + 12,
      node.y + Math.max(8, (node.height - textHeight) / 2),
      Math.max(40, node.width - 24),
      textHeight,
    ),
    strokeColor: node.strokeColor ?? "#2B2A28",
    text: node.label,
    originalText: node.label,
    fontSize: 15,
    fontFamily: 2,
    textAlign: "center",
    verticalAlign: "middle",
    containerId: node.exShapeId,
    lineHeight: 1.25,
    autoResize: true,
  } as unknown as ExcalidrawElement;

  return { shapeEl, labelEl };
}

export function compileEdgeElements(
  edge: AIEdge,
  fromNode: PositionedAINode,
  toNode: PositionedAINode,
): { arrowEl: ExcalidrawElement; labelEl: ExcalidrawElement | null } {
  const arrowId = `ai_edge_${edge.from}_${edge.to}_${Math.random().toString(36).slice(2, 6)}`;
  const sx = fromNode.x + fromNode.width / 2;
  const sy = fromNode.y + fromNode.height / 2;
  const tx = toNode.x + toNode.width / 2;
  const ty = toNode.y + toNode.height / 2;
  const dx = tx - sx;
  const dy = ty - sy;

  const lblId = edge.label ? `ai_elbl_${edge.from}_${edge.to}_${Math.random().toString(36).slice(2, 6)}` : null;

  const arrowEl = {
    ...baseProps(arrowId, "arrow", sx, sy, Math.abs(dx) || 1, Math.abs(dy) || 1),
    strokeStyle: edge.style ?? "solid",
    points: [
      [0, 0],
      [dx, dy],
    ],
    lastCommittedPoint: null,
    startBinding: { elementId: fromNode.exShapeId, focus: 0, gap: 6 },
    endBinding: { elementId: toNode.exShapeId, focus: 0, gap: 6 },
    startArrowhead: null,
    endArrowhead: edge.endArrowhead === "none" ? null : "arrow",
    elbowed: false,
    boundElements: lblId ? [{ id: lblId, type: "text" as const }] : [],
  } as unknown as ExcalidrawElement;

  const labelEl =
    edge.label && lblId
      ? ({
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
        } as unknown as ExcalidrawElement)
      : null;

  return { arrowEl, labelEl };
}
