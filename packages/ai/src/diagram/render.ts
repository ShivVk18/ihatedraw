/**
 * Turns a laid-out diagram into canvas elements. Pure: no scene access.
 *
 * - cards: rounded rects (pills for start/end) coloured by role tone, with
 *   bound texts for the mono role tag, the label (18 px), the note (13 px)
 *   and ER fields; members carry `frameId` = their group container.
 * - edges: arrows bound to both ends (cards, or sequence activation bars);
 *   orthogonal routes are elbowed, others straight.
 * - decorations: axis, stems, bones, lifelines, pins, frames, titles.
 *
 * Every element carries `customData: { createdBy: "agent", agentRunId,
 * diagramId, role }` (ADR-017). Ids keep the `ai_` prefix for the current
 * canvas fade-in until B switches to `createdBy`.
 */
import type { CanvasElement, PointBinding } from "@sketchdoc/core/canvas-types";
import type { CanvasTheme, CanvasTone, ToneColors } from "@sketchdoc/core/canvas-theme";
import { DEFAULT_CANVAS_THEME } from "@sketchdoc/core/canvas-theme";
import { center } from "./geometry";
import { CARD } from "./measure";
import { toneForRole } from "./styles";
import type { Box, DiagramGraph, LaidOutDecoration, LaidOutEdge, LaidOutGroup, LaidOutNode, Point } from "./types";

export type RenderRole =
  | "group"
  | "groupLabel"
  | "node"
  | "tag"
  | "label"
  | "note"
  | "fields"
  | "edge"
  | "edgeLabel"
  | "decoration"
  | "skeleton";

export interface RenderStep {
  label: string;
  elementIds: string[];
  /** Skeleton ids this step replaces. */
  replaces: string[];
  focus: Point;
  kind: "group" | "decoration" | "node" | "edge";
}

export interface RenderedDiagram {
  diagramId: string;
  agentRunId: string;
  /** Every final element, back to front. */
  elements: CanvasElement[];
  /** Faint placeholders shown as soon as layout is done. */
  skeletons: CanvasElement[];
  /** Draw order for animateInsert: groups and decorations, then cards, then edges. */
  steps: RenderStep[];
  bounds: Box;
}

export interface RenderOptions {
  diagramId?: string;
  /** Agent run id stamped on every element (one run = one undo step). */
  agentRunId?: string;
}

const BRANCH_TONES: readonly CanvasTone[] = ["accent", "positive", "warm", "caution", "neutral", "sticky"];

let seedCounter = 7;
function seed(): number {
  seedCounter = (seedCounter * 48271) % 2147483647;
  return seedCounter;
}

const safeId = (raw: string) => raw.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 40);

export function createDiagramId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function toCanvasElements(graph: DiagramGraph, theme: CanvasTheme = DEFAULT_CANVAS_THEME, opts: RenderOptions = {}): RenderedDiagram {
  const T = theme;
  const diagramId = opts.diagramId ?? createDiagramId();
  const agentRunId = opts.agentRunId ?? `run_${diagramId}`;
  const meta = (role: RenderRole, extra: Record<string, unknown> = {}) => ({ createdBy: "agent", agentRunId, diagramId, role, ...extra });
  const now = Date.now();

  const base = (id: string, type: CanvasElement["type"], box: Box, extra: Partial<CanvasElement> = {}): CanvasElement => ({
    id,
    type,
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.width),
    height: Math.round(box.height),
    angle: 0,
    strokeColor: T.text,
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
    updated: now,
    link: null,
    locked: false,
    ...extra,
  });

  const text = (
    id: string,
    box: Box,
    value: string,
    o: { size: number; family: number; color: string; weight: number; role: RenderRole; containerId?: string | null; frameId?: string | null; align?: "left" | "center"; lineHeight?: number; chip?: boolean },
  ): CanvasElement =>
    base(id, "text", box, {
      strokeColor: o.color,
      strokeWidth: 1,
      text: value,
      originalText: value,
      fontSize: o.size,
      fontFamily: o.family,
      textAlign: o.align ?? "left",
      verticalAlign: "middle",
      containerId: o.containerId ?? null,
      frameId: o.frameId ?? null,
      lineHeight: o.lineHeight ?? 1.25,
      autoResize: false,
      customData: meta(o.role, { fontWeight: o.weight, ...(o.chip ? { chip: true } : {}) }),
    });

  // Groups
  const groupEl = new Map<string, string>();
  const groupEls: CanvasElement[][] = [];
  const containers = graph.groups.filter((g) => g.container);
  for (const g of containers) {
    const id = `ai_grp_${diagramId}_${safeId(g.id)}`;
    groupEl.set(g.id, id);
    groupEls.push(renderGroup(g, id));
  }
  // Non-container groups (fishbone categories) are drawn as decorations.

  function renderGroup(g: LaidOutGroup, id: string): CanvasElement[] {
    const labelId = `${id}_label`;
    const rect = base(id, "rectangle", g, {
      strokeColor: T.group.stroke,
      backgroundColor: T.group.fill,
      strokeWidth: 1,
      roundness: { type: 3, value: T.radius.group },
      boundElements: [{ id: labelId, type: "text" }],
      customData: meta("group", { specId: g.id, cornerRadius: T.radius.group }),
    });
    const label = text(labelId, g.labelBox, g.group.label, { size: T.font.groupSize, family: T.font.sans, color: T.group.label, weight: 600, role: "groupLabel", containerId: id });
    return [rect, label];
  }

  // Cards
  const branchIndex = new Map<string, number>();
  for (const n of graph.nodes) if (n.branch && !branchIndex.has(n.branch)) branchIndex.set(n.branch, branchIndex.size);
  const toneOf = (n: LaidOutNode): ToneColors => {
    if (n.branch && graph.recipe === "radialTree" && n.node.role !== "question") {
      return T.tone[BRANCH_TONES[branchIndex.get(n.branch)! % BRANCH_TONES.length]!];
    }
    return T.tone[toneForRole(n.node.role)];
  };

  const cardEl = new Map<string, CanvasElement>();
  const cardTexts = new Map<string, CanvasElement[]>();
  for (const n of graph.nodes) {
    const id = `ai_node_${diagramId}_${safeId(n.id)}`;
    const frameId = n.node.group ? (groupEl.get(n.node.group) ?? null) : null;
    const tone = toneOf(n);
    const innerX = n.x + CARD.padX;
    const innerW = n.width - CARD.padX * 2;
    const t = n.text;
    const contentH =
      CARD.tagLine + CARD.gap + t.labelLines.length * CARD.labelLine + (t.noteLines.length ? CARD.gap + t.noteLines.length * CARD.noteLine : 0) + (t.fieldLines.length ? CARD.gap * 3 + t.fieldLines.length * CARD.fieldLine : 0);
    let y = n.y + Math.round((n.height - contentH) / 2);
    const common = { containerId: id, frameId };
    const texts: CanvasElement[] = [];
    texts.push(text(`${id}_tag`, { x: innerX, y, width: innerW, height: CARD.tagLine }, t.tag.toUpperCase(), { ...common, size: T.font.roleSize, family: T.font.mono, color: tone.tag, weight: 500, role: "tag" }));
    y += CARD.tagLine + CARD.gap;
    const labelH = t.labelLines.length * CARD.labelLine;
    texts.push(text(`${id}_label`, { x: innerX, y, width: innerW, height: labelH }, t.labelLines.join("\n"), { ...common, size: T.font.labelSize, family: T.font.sans, color: T.text, weight: 600, role: "label", lineHeight: CARD.labelLine / T.font.labelSize }));
    y += labelH;
    if (t.noteLines.length) {
      y += CARD.gap;
      const h = t.noteLines.length * CARD.noteLine;
      texts.push(text(`${id}_note`, { x: innerX, y, width: innerW, height: h }, t.noteLines.join("\n"), { ...common, size: T.font.noteSize, family: T.font.sans, color: T.textMuted, weight: 400, role: "note", lineHeight: CARD.noteLine / T.font.noteSize }));
      y += h;
    }
    if (t.fieldLines.length) {
      y += CARD.gap * 3;
      const h = t.fieldLines.length * CARD.fieldLine;
      texts.push(text(`${id}_fields`, { x: innerX, y, width: innerW, height: h }, t.fieldLines.join("\n"), { ...common, size: T.font.noteSize, family: T.font.mono, color: T.text, weight: 400, role: "fields", lineHeight: CARD.fieldLine / T.font.noteSize }));
    }
    const card = base(id, n.shape === "pill" ? "pill" : "rectangle", n, {
      strokeColor: tone.stroke,
      backgroundColor: tone.fill,
      strokeStyle: tone.strokeStyle,
      roundness: { type: 3, value: n.shape === "pill" ? n.height / 2 : T.radius.card },
      frameId,
      boundElements: texts.map((x) => ({ id: x.id, type: "text" as const })),
      customData: meta("node", { specId: n.id, nodeRole: n.node.role, ...(n.pin ? { pin: n.pin } : {}) }),
    });
    cardEl.set(n.id, card);
    cardTexts.set(n.id, texts);
  }

  // Decorations
  const decoEl = new Map<string, CanvasElement[]>();
  for (const d of graph.decorations) decoEl.set(d.id, renderDecoration(d));

  function renderDecoration(d: LaidOutDecoration): CanvasElement[] {
    const id = `ai_deco_${diagramId}_${safeId(d.id)}`;
    const tone = d.tone ? T.tone[d.tone as CanvasTone] : undefined;
    switch (d.kind) {
      case "line": {
        const pts = d.points ?? [
          { x: d.box.x, y: d.box.y },
          { x: d.box.x + d.box.width, y: d.box.y + d.box.height },
        ];
        const x0 = pts[0]!.x;
        const y0 = pts[0]!.y;
        return [
          base(id, d.arrowhead ? "arrow" : "line", lineBox(pts), {
            x: x0,
            y: y0,
            strokeColor: T.connector,
            strokeStyle: d.dashed ? "dashed" : "solid",
            points: pts.map((p) => [p.x - x0, p.y - y0] as const),
            startArrowhead: null,
            endArrowhead: d.arrowhead ? "arrow" : null,
            elbowed: false,
            customData: meta("decoration", { decoration: d.id }),
          }),
        ];
      }
      case "text":
        return [text(id, d.box, d.text ?? "", { size: d.fontSize ?? T.font.groupSize, family: T.font.sans, color: T.text, weight: d.id === "title" || d.id.startsWith("title-") ? 700 : 600, role: "decoration", align: d.id.startsWith("title-") ? "center" : "left" })];
      case "chip":
        return [
          text(id, d.box, d.text ?? "", {
            size: d.fontSize ?? T.font.groupSize + 1,
            family: T.font.sans,
            color: d.tone ? (tone?.tag ?? T.text) : T.text,
            weight: d.fontSize ? 500 : 700,
            role: "decoration",
            align: "center",
            chip: true,
          }),
        ];
      case "frame":
        return [base(id, "rectangle", d.box, { strokeColor: T.textMuted, backgroundColor: T.group.fill, strokeStyle: "dashed", strokeWidth: 1, roundness: { type: 3, value: T.radius.group }, customData: meta("decoration", { decoration: d.id }) })];
      case "bar":
        return [base(id, "rectangle", d.box, { strokeColor: tone?.stroke ?? T.accent, backgroundColor: tone?.fill ?? T.accentSoft, strokeWidth: 1, customData: meta("decoration", { decoration: d.id, bar: true }) })];
      case "pin": {
        const el = base(id, "ellipse", d.box, { strokeColor: tone?.stroke ?? T.accent, backgroundColor: d.text ? (tone?.stroke ?? T.accent) : (tone?.stroke ?? T.accent), strokeWidth: 1, customData: meta("decoration", { decoration: d.id }) });
        if (!d.text) return [el];
        const t = text(`${id}_n`, d.box, d.text, { size: 12, family: T.font.sans, color: T.tone.neutral.fill, weight: 700, role: "decoration", containerId: id, align: "center" });
        el.boundElements = [{ id: t.id, type: "text" }];
        return [el, t];
      }
    }
  }

  // Edges
  const bindTarget = (elementId: string): CanvasElement | undefined => cardEl.get(elementId) ?? decoEl.get(elementId)?.[0];
  const edgeEls: Array<{ arrow: CanvasElement; label?: CanvasElement; edge: LaidOutEdge }> = [];
  for (const e of graph.edges) {
    const from = bindTarget(e.fromElement);
    const to = bindTarget(e.toElement);
    if (!from || !to) continue;
    const id = `ai_edge_${diagramId}_${e.id}`;
    const pts = e.points;
    const x0 = pts[0]!.x;
    const y0 = pts[0]!.y;
    const binding = (el: CanvasElement, p: Point): PointBinding => ({
      elementId: el.id,
      focus: 0,
      gap: 0,
      fixedPoint: [el.width ? (p.x - el.x) / el.width : 0.5, el.height ? (p.y - el.y) / el.height : 0.5],
    });
    const fa = graph.nodes.find((n) => n.id === e.fromElement)?.node.group;
    const fb = graph.nodes.find((n) => n.id === e.toElement)?.node.group;
    const frameId = fa && fa === fb ? (groupEl.get(fa) ?? null) : null;
    const labelId = `${id}_label`;
    const arrow = base(id, "arrow", lineBox(pts), {
      x: x0,
      y: y0,
      strokeColor: T.connector,
      strokeStyle: e.edge.style === "dashed" ? "dashed" : "solid",
      points: pts.map((p) => [p.x - x0, p.y - y0] as const),
      startArrowhead: e.edge.style === "bidirectional" ? "arrow" : null,
      endArrowhead: "arrow",
      elbowed: e.orthogonal,
      frameId,
      startBinding: binding(from, pts[0]!),
      endBinding: binding(to, pts[pts.length - 1]!),
      boundElements: e.label && e.edge.label ? [{ id: labelId, type: "text" }] : null,
      customData: meta("edge", { from: e.edge.from, to: e.edge.to, style: e.edge.style }),
    });
    for (const el of [from, to]) el.boundElements = [...(el.boundElements ?? []), { id, type: "arrow" }];
    const label =
      e.label && e.edge.label
        ? text(labelId, e.label, e.edge.label, { size: T.font.edgeLabelSize, family: T.font.sans, color: T.textMuted, weight: 500, role: "edgeLabel", containerId: id, frameId, align: "center", chip: true })
        : undefined;
    edgeEls.push({ arrow, edge: e, ...(label ? { label } : {}) });
  }

  // Skeletons
  const skeletonId = (nodeId: string) => `ai_skel_${diagramId}_${safeId(nodeId)}`;
  const skeletons = graph.nodes.map((n) =>
    base(skeletonId(n.id), "rectangle", n, {
      strokeColor: "transparent",
      backgroundColor: T.skeleton,
      strokeWidth: 0,
      opacity: 55,
      roundness: { type: 3, value: T.radius.card },
      customData: meta("skeleton"),
    }),
  );

  // Steps: groups and free decorations, then cards (with their own stems, ribs, pins), then edges.
  const OWNED = /^(stem|dot|rib|pin|leader)-(.+)$/;
  const ownerOf = (d: LaidOutDecoration) => {
    const m = d.id.match(OWNED);
    return m && graph.nodes.some((n) => n.id === m[2]) ? m[2]! : null;
  };
  const ownedDecos = new Map<string, CanvasElement[]>();
  const freeDecos: Array<{ d: LaidOutDecoration; els: CanvasElement[] }> = [];
  for (const d of graph.decorations) {
    const els = decoEl.get(d.id)!;
    const owner = ownerOf(d);
    if (owner) ownedDecos.set(owner, [...(ownedDecos.get(owner) ?? []), ...els]);
    else if (d.kind !== "bar") freeDecos.push({ d, els });
  }
  const steps: RenderStep[] = [];
  containers.forEach((g, i) => {
    steps.push({ label: `Grouping ${g.group.label}`, elementIds: groupEls[i]!.map((e) => e.id), replaces: [], focus: { x: g.x + 24, y: g.y + 20 }, kind: "group" });
  });
  if (freeDecos.length) {
    steps.push({ label: "Setting up", elementIds: freeDecos.flatMap((f) => f.els.map((e) => e.id)), replaces: [], focus: center(graph.bounds), kind: "decoration" });
  }
  const order = [...graph.drawOrder, ...graph.nodes.map((n) => n.id).filter((id) => !graph.drawOrder.includes(id))];
  for (const nodeId of order) {
    const card = cardEl.get(nodeId);
    if (!card) continue;
    const n = graph.nodes.find((x) => x.id === nodeId)!;
    steps.push({
      label: `Drawing ${n.node.label}`,
      elementIds: [...(ownedDecos.get(nodeId) ?? []).map((e) => e.id), card.id, ...cardTexts.get(nodeId)!.map((t) => t.id)],
      replaces: [skeletonId(nodeId)],
      focus: center(n),
      kind: "node",
    });
  }
  for (const e of edgeEls) {
    const bars = [e.edge.fromElement, e.edge.toElement].filter((id) => decoEl.has(id)).flatMap((id) => decoEl.get(id)!.map((x) => x.id));
    const last = e.edge.points[e.edge.points.length - 1]!;
    steps.push({ label: "Connecting", elementIds: [...bars, e.arrow.id, ...(e.label ? [e.label.id] : [])], replaces: [], focus: last, kind: "edge" });
  }

  const decoOf = (pred: (d: LaidOutDecoration) => boolean) => graph.decorations.filter(pred).flatMap((d) => decoEl.get(d.id)!);
  const elements: CanvasElement[] = [
    ...groupEls.flat(),
    ...decoOf((d) => d.kind === "frame"),
    // Lines behind cards.
    ...decoOf((d) => d.kind === "line"),
    ...graph.nodes.flatMap((n) => [cardEl.get(n.id)!, ...cardTexts.get(n.id)!]),
    ...decoOf((d) => d.kind === "bar"),
    ...edgeEls.map((e) => e.arrow),
    ...decoOf((d) => d.kind === "pin" || d.kind === "text" || d.kind === "chip"),
    // Labels last so their chips sit on top of every connector.
    ...edgeEls.flatMap((e) => (e.label ? [e.label] : [])),
  ];
  // Every element exactly once.
  const seen = new Set<string>();
  const unique = elements.filter((el) => (seen.has(el.id) ? false : (seen.add(el.id), true)));
  return { diagramId, agentRunId, elements: unique, skeletons, steps, bounds: graph.bounds };
}

function lineBox(pts: Point[]): Box {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}
