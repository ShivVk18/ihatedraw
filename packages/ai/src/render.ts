import type { CanvasElement, PointBinding } from "@sketchdoc/core/canvas-types";
import { DIAGRAM_THEME, diagramNodeStyle } from "./design-tokens";
import type { Box, DiagramLayout, LaidOutEdge, LaidOutGroup, LaidOutNode, Point } from "./layout";

/* ===========================================================================
 * Diagram spec v2 renderer: turns a laid-out diagram into canvas elements.
 *
 * - group container: rounded rect (role "group"), its name as bound text;
 *   member cards carry `frameId` = container id so they move with it.
 * - card: rounded rect styled by node type, with bound texts for the mono
 *   type tag, the label (18px) and the optional note (13px grey).
 * - edge: elbow arrow bound to both cards (startBinding / endBinding), dashed
 *   when async, optional 13px label on a white chip (bound to the arrow).
 *
 * Every id starts with "ai_" so the canvas plays its fade-in on arrival.
 * ========================================================================= */

export type DiagramRole = "group" | "groupLabel" | "node" | "type" | "label" | "note" | "edge" | "edgeLabel" | "skeleton";

export interface RenderedNode {
  specId: string;
  card: CanvasElement;
  texts: CanvasElement[];
  order: number;
  /** Placeholder this card replaces while drawing. */
  skeletonId: string;
}

export interface RenderedGroup {
  specId: string;
  container: CanvasElement;
  label: CanvasElement;
}

export interface RenderedEdge {
  arrow: CanvasElement;
  label?: CanvasElement;
}

export interface RenderedDiagram {
  diagramId: string;
  groups: RenderedGroup[];
  /** In draw order (ELK layer, then top to bottom). */
  nodes: RenderedNode[];
  edges: RenderedEdge[];
  /** Faint placeholders shown as soon as layout is done. */
  skeletons: CanvasElement[];
  /** Every final element, back to front. */
  elements: CanvasElement[];
}

const T = DIAGRAM_THEME;
const CARD_PAD_X = 24;
const TYPE_LINE = 14;
const LABEL_LINE = 22;
const NOTE_LINE = 16;

let seedCounter = 1;
function seed(): number {
  seedCounter = (seedCounter * 48271) % 2147483647;
  return seedCounter;
}

function safeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 40);
}

function base(
  id: string,
  type: CanvasElement["type"],
  box: Box,
  extra: Partial<CanvasElement> = {},
): CanvasElement {
  return {
    id,
    type,
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    angle: 0,
    strokeColor: T.ink,
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: T.strokeWidth,
    strokeStyle: "solid",
    roundness: null,
    roughness: 0,
    opacity: 100,
    seed: seed(),
    version: 1,
    versionNonce: seed(),
    index: null,
    isDeleted: false,
    groupIds: [],
    frameId: null,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
    ...extra,
  };
}

function text(
  id: string,
  box: Box,
  value: string,
  opts: {
    fontSize: number;
    fontFamily: number;
    color: string;
    containerId: string | null;
    frameId?: string | null;
    align?: "left" | "center";
    fontWeight?: number;
    role: DiagramRole;
    diagramId: string;
    chip?: boolean;
    lineHeight?: number;
  },
): CanvasElement {
  return base(id, "text", box, {
    strokeColor: opts.color,
    strokeWidth: 1,
    text: value,
    originalText: value,
    fontSize: opts.fontSize,
    fontFamily: opts.fontFamily,
    textAlign: opts.align ?? "left",
    verticalAlign: "middle",
    containerId: opts.containerId,
    frameId: opts.frameId ?? null,
    lineHeight: opts.lineHeight ?? 1.2,
    autoResize: false,
    customData: {
      role: opts.role,
      diagramId: opts.diagramId,
      ...(opts.fontWeight ? { fontWeight: opts.fontWeight } : {}),
      ...(opts.chip ? { chip: true } : {}),
    },
  });
}

/* ------------------------------------------------------------------------- */

function renderGroup(g: LaidOutGroup, diagramId: string): RenderedGroup {
  const id = `ai_grp_${diagramId}_${safeId(g.id)}`;
  const labelId = `ai_grplbl_${diagramId}_${safeId(g.id)}`;
  const container = base(id, "rectangle", g, {
    strokeColor: T.groupBorder,
    backgroundColor: T.groupFill,
    strokeWidth: 1,
    roundness: { type: 3, value: 16 },
    boundElements: [{ id: labelId, type: "text" }],
    customData: { role: "group", diagramId, specId: g.id, cornerRadius: 16 },
  });
  const label = text(
    labelId,
    { x: g.x + 16, y: g.y + 12, width: Math.max(40, g.width - 32), height: 20 },
    g.group.label,
    {
      fontSize: T.groupLabelFontSize,
      fontFamily: T.fontSans,
      color: T.inkSecondary,
      containerId: id,
      fontWeight: 600,
      role: "groupLabel",
      diagramId,
    },
  );
  return { specId: g.id, container, label };
}

const skeletonIdFor = (diagramId: string, specId: string) => `ai_skel_${diagramId}_${safeId(specId)}`;

function renderNode(n: LaidOutNode, diagramId: string, groupElId: string | null): RenderedNode {
  const style = diagramNodeStyle(n.node.type);
  const id = `ai_node_${diagramId}_${safeId(n.id)}`;
  const hasNote = Boolean(n.node.note);
  const contentH = TYPE_LINE + LABEL_LINE + (hasNote ? NOTE_LINE : 0);
  let y = n.y + Math.round((n.height - contentH) / 2);
  const innerW = n.width - CARD_PAD_X * 2;
  const common = { containerId: id, frameId: groupElId, diagramId };

  const typeText = text(`${id}_type`, { x: n.x + CARD_PAD_X, y, width: innerW, height: TYPE_LINE }, style.typeTag, {
    ...common,
    fontSize: T.typeFontSize,
    fontFamily: T.fontMono,
    color: style.typeColor,
    fontWeight: 500,
    role: "type",
  });
  y += TYPE_LINE;
  const labelText = text(`${id}_label`, { x: n.x + CARD_PAD_X, y, width: innerW, height: LABEL_LINE }, n.node.label, {
    ...common,
    fontSize: T.labelFontSize,
    fontFamily: T.fontSans,
    color: T.ink,
    fontWeight: 600,
    role: "label",
  });
  y += LABEL_LINE;
  const texts = [labelText, typeText];
  if (hasNote) {
    texts.push(
      text(`${id}_note`, { x: n.x + CARD_PAD_X, y, width: innerW, height: NOTE_LINE }, n.node.note!, {
        ...common,
        fontSize: T.noteFontSize,
        fontFamily: T.fontSans,
        color: T.inkSecondary,
        fontWeight: 400,
        role: "note",
      }),
    );
  }

  const card = base(id, "rectangle", n, {
    strokeColor: style.stroke,
    backgroundColor: style.fill,
    strokeStyle: style.strokeStyle,
    roundness: { type: 3 },
    frameId: groupElId,
    boundElements: texts.map((t) => ({ id: t.id, type: "text" as const })),
    customData: { role: "node", diagramId, specId: n.id, nodeType: n.node.type },
  });
  return { specId: n.id, card, texts, order: n.order, skeletonId: skeletonIdFor(diagramId, n.id) };
}

function renderEdge(
  e: LaidOutEdge,
  diagramId: string,
  fromCard: CanvasElement,
  toCard: CanvasElement,
  frameId: string | null,
): RenderedEdge {
  const id = `ai_edge_${diagramId}_${e.id}`;
  const pts = e.points;
  const x0 = pts[0]!.x;
  const y0 = pts[0]!.y;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const binding = (el: CanvasElement, p: Point): PointBinding => ({
    elementId: el.id,
    focus: 0,
    gap: 0,
    // Where on the card the arrow attaches, as a 0..1 ratio of its box.
    fixedPoint: [
      el.width ? (p.x - el.x) / el.width : 0.5,
      el.height ? (p.y - el.y) / el.height : 0.5,
    ],
  });
  const labelId = `${id}_label`;
  const arrow = base(
    id,
    "arrow",
    {
      x: x0,
      y: y0,
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    },
    {
      strokeColor: T.connector,
      strokeStyle: e.edge.kind === "async" ? "dashed" : "solid",
      points: pts.map((p) => [p.x - x0, p.y - y0] as const),
      startArrowhead: null,
      endArrowhead: "arrow",
      elbowed: true,
      frameId,
      startBinding: binding(fromCard, pts[0]!),
      endBinding: binding(toCard, pts[pts.length - 1]!),
      boundElements: e.label ? [{ id: labelId, type: "text" }] : null,
      customData: { role: "edge", diagramId, from: e.edge.from, to: e.edge.to, kind: e.edge.kind },
    },
  );
  const label =
    e.label && e.edge.label
      ? text(labelId, e.label, e.edge.label, {
          fontSize: T.edgeLabelFontSize,
          fontFamily: T.fontSans,
          color: T.inkSecondary,
          containerId: id,
          frameId,
          align: "center",
          fontWeight: 500,
          role: "edgeLabel",
          diagramId,
          chip: true,
        })
      : undefined;
  return { arrow, ...(label ? { label } : {}) };
}

/** Converts a laid-out diagram into canvas elements. Pure: no scene access. */
export function renderDiagram(layout: DiagramLayout, diagramId: string): RenderedDiagram {
  const groups = layout.groups.map((g) => renderGroup(g, diagramId));
  const groupEl = new Map(groups.map((g) => [g.specId, g.container.id]));

  const nodes = [...layout.nodes]
    .sort((a, b) => a.order - b.order)
    .map((n) => renderNode(n, diagramId, groupEl.get(n.node.group) ?? null));
  const cardBySpec = new Map(nodes.map((n) => [n.specId, n.card]));
  const groupOfSpec = new Map(layout.nodes.map((n) => [n.id, n.node.group]));

  const edges: RenderedEdge[] = [];
  for (const e of layout.edges) {
    const from = cardBySpec.get(e.edge.from);
    const to = cardBySpec.get(e.edge.to);
    if (!from || !to) continue;
    const ga = groupOfSpec.get(e.edge.from);
    const frameId = ga && ga === groupOfSpec.get(e.edge.to) ? (groupEl.get(ga) ?? null) : null;
    const r = renderEdge(e, diagramId, from, to, frameId);
    edges.push(r);
    // Cards list the arrows bound to them so the canvas can re-route on move.
    for (const card of [from, to]) {
      card.boundElements = [...(card.boundElements ?? []), { id: r.arrow.id, type: "arrow" }];
    }
  }

  const skeletons = layout.nodes.map((n) =>
    base(skeletonIdFor(diagramId, n.id), "rectangle", n, {
      strokeColor: "transparent",
      backgroundColor: T.skeleton,
      strokeWidth: 0,
      opacity: 55,
      roundness: { type: 3 },
      customData: { role: "skeleton", diagramId },
    }),
  );

  const elements: CanvasElement[] = [
    ...groups.flatMap((g) => [g.container, g.label]),
    ...nodes.flatMap((n) => [n.card, ...n.texts]),
    ...edges.map((e) => e.arrow),
    // Labels last so their white chips sit on top of every connector.
    ...edges.flatMap((e) => (e.label ? [e.label] : [])),
  ];
  return { diagramId, groups, nodes, edges, skeletons, elements };
}
