import ELK from "elkjs/lib/elk.bundled.js";
import type { DiagramEdge, DiagramGroup, DiagramNode, DiagramSpec } from "./schema";
import { DIAGRAM_THEME } from "./design-tokens";
import { measureLineWidth } from "./text-measure";

/* ===========================================================================
 * Diagram layout (spec v2): ELK layered, left → right, one container per group.
 *
 * Each group is an ELK parent node with its members as children
 * (INCLUDE_CHILDREN). Groups are ordered along the flow with ELK partitions.
 * Edges inside a group are routed here (straight drops or a lane in the
 * group's right padding) so each group stays a compact column; ELK routes
 * every edge between groups. If the result is too tall (h/w > 1.4) we re-run
 * with intra-group edges handed to ELK too (members spread sideways) and keep
 * the result whose aspect ratio is closer to a landscape viewport.
 * ========================================================================= */

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LaidOutNode extends Box {
  id: string;
  node: DiagramNode;
  /** Draw order along the flow (ELK layer, then top to bottom). */
  order: number;
}

export interface LaidOutGroup extends Box {
  id: string;
  group: DiagramGroup;
}

export interface LaidOutEdge {
  id: string;
  edge: DiagramEdge;
  /** Absolute polyline, first point on the source border, last on the target border. */
  points: Point[];
  /** Top-left of the label chip, when the edge has a label. */
  label?: Box;
}

export interface DiagramLayout {
  nodes: LaidOutNode[];
  groups: LaidOutGroup[];
  edges: LaidOutEdge[];
  bounds: Box;
  /** "columns": intra-group edges self-routed; "spread": all edges routed by ELK. */
  variant: "columns" | "spread";
}

export const GROUP_PADDING = { top: 44, left: 24, bottom: 24, right: 24 } as const;
const LANE_GAP = 12;
const LANE_INSET = 14;
const MAX_NODE_WIDTH = 300;
const TALL_RATIO = 1.4;
const TARGET_ASPECT = 1.6;

const BASE_OPTIONS: Record<string, string> = {
  "elk.algorithm": "layered",
  "elk.direction": "RIGHT",
  "elk.hierarchyHandling": "INCLUDE_CHILDREN",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
  "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
  "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
  "elk.spacing.nodeNode": "40",
  "elk.layered.spacing.nodeNodeBetweenLayers": "90",
  "elk.spacing.edgeEdge": "14",
  "elk.layered.spacing.edgeNodeBetweenLayers": "24",
  "elk.edgeLabels.placement": "CENTER",
  "elk.partitioning.activate": "true",
  "elk.json.edgeCoords": "ROOT",
  "elk.json.shapeCoords": "ROOT",
};

/* ------------------------------------------------------------------------- */
/* Measuring                                                                  */
/* ------------------------------------------------------------------------- */

/** Node size: width = max(180, textWidth + 48), height = note ? 76 : 56. */
export function measureDiagramNode(node: DiagramNode): { width: number; height: number } {
  const T = DIAGRAM_THEME;
  const textW = Math.max(
    measureLineWidth(node.label, T.labelFontSize, T.fontSans, 600),
    node.note ? measureLineWidth(node.note, T.noteFontSize, T.fontSans, 400) : 0,
    measureLineWidth(node.type, T.typeFontSize, T.fontMono, 500),
  );
  return {
    width: Math.min(MAX_NODE_WIDTH, Math.max(180, Math.ceil(textW) + 48)),
    height: node.note ? 76 : 56,
  };
}

export function measureEdgeLabel(text: string): { width: number; height: number } {
  const T = DIAGRAM_THEME;
  return {
    width: Math.ceil(measureLineWidth(text, T.edgeLabelFontSize, T.fontSans, 500)) + 14,
    height: Math.ceil(T.edgeLabelFontSize * 1.25) + 8,
  };
}

/* ------------------------------------------------------------------------- */
/* Group ordering                                                             */
/* ------------------------------------------------------------------------- */

/**
 * Orders groups along the main flow: longest path over the group graph
 * (back edges ignored), ties broken by the model's order.
 */
export function orderGroups(spec: DiagramSpec): DiagramGroup[] {
  const ranks = rankGroups(spec);
  const index = new Map(spec.groups.map((g, i) => [g.id, i]));
  return [...spec.groups].sort(
    (a, b) => ranks.get(a.id)! - ranks.get(b.id)! || index.get(a.id)! - index.get(b.id)!,
  );
}

/** Flow rank per group (column index); groups on the same rank share a column. */
export function rankGroups(spec: DiagramSpec): Map<string, number> {
  const groupOf = new Map(spec.nodes.map((n) => [n.id, n.group]));
  const index = new Map(spec.groups.map((g, i) => [g.id, i]));
  const out = new Map<string, Set<string>>(spec.groups.map((g) => [g.id, new Set()]));
  for (const e of spec.edges) {
    const a = groupOf.get(e.from);
    const b = groupOf.get(e.to);
    if (a && b && a !== b) out.get(a)?.add(b);
  }

  // DFS to drop back edges, visiting in model order.
  const state = new Map<string, 0 | 1 | 2>();
  const dag = new Map<string, string[]>(spec.groups.map((g) => [g.id, []]));
  const visit = (g: string) => {
    state.set(g, 1);
    const next = [...(out.get(g) ?? [])].sort((x, y) => (index.get(x) ?? 0) - (index.get(y) ?? 0));
    for (const n of next) {
      const s = state.get(n) ?? 0;
      if (s === 1) continue; // back edge
      dag.get(g)!.push(n);
      if (s === 0) visit(n);
    }
    state.set(g, 2);
  };
  for (const g of spec.groups) if (!state.get(g.id)) visit(g.id);

  const rank = new Map<string, number>(spec.groups.map((g) => [g.id, 0]));
  // Relax in topological order (repeat |G| times; graphs are tiny).
  for (let i = 0; i < spec.groups.length; i++) {
    for (const [g, nexts] of dag) {
      for (const n of nexts) rank.set(n, Math.max(rank.get(n)!, rank.get(g)! + 1));
    }
  }
  return rank;
}

/** Stable topological order of a group's members along its internal edges. */
function orderMembers(members: DiagramNode[], edges: DiagramEdge[]): DiagramNode[] {
  const ids = new Set(members.map((m) => m.id));
  const indeg = new Map(members.map((m) => [m.id, 0]));
  const internal = edges.filter((e) => ids.has(e.from) && ids.has(e.to));
  for (const e of internal) indeg.set(e.to, indeg.get(e.to)! + 1);
  const result: DiagramNode[] = [];
  const done = new Set<string>();
  while (result.length < members.length) {
    let next = members.find((m) => !done.has(m.id) && indeg.get(m.id) === 0);
    if (!next) next = members.find((m) => !done.has(m.id))!; // cycle: take model order
    done.add(next.id);
    result.push(next);
    for (const e of internal) if (e.from === next.id) indeg.set(e.to, indeg.get(e.to)! - 1);
  }
  return result;
}

/* ------------------------------------------------------------------------- */
/* ELK                                                                        */
/* ------------------------------------------------------------------------- */

interface ElkSectionOut {
  startPoint: Point;
  endPoint: Point;
  bendPoints?: Point[];
}
interface ElkEdgeOut {
  id: string;
  sections?: ElkSectionOut[];
}
interface ElkNodeOut {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: ElkNodeOut[];
  edges?: ElkEdgeOut[];
}

let elkInstance: InstanceType<typeof ELK> | null = null;
function getElk() {
  if (!elkInstance) elkInstance = new ELK();
  return elkInstance;
}

interface RunOptions {
  includeIntra: boolean;
  /** Extra right padding per group (lanes for self-routed edges). */
  extraRight: Map<string, number>;
}

interface RunResult {
  nodes: Map<string, Box>;
  groups: Map<string, Box>;
  elkEdges: Map<string, { points: Point[] }>;
}

const edgeId = (i: number) => `e${i}`;

async function runElk(
  spec: DiagramSpec,
  orderedGroups: DiagramGroup[],
  ranks: Map<string, number>,
  sizes: Map<string, { width: number; height: number }>,
  opts: RunOptions,
): Promise<RunResult> {
  const groupOf = new Map(spec.nodes.map((n) => [n.id, n.group]));
  const children = orderedGroups.map((g) => {
    const partition = ranks.get(g.id) ?? 0;
    const members = orderMembers(
      spec.nodes.filter((n) => n.group === g.id),
      spec.edges,
    );
    const right = GROUP_PADDING.right + (opts.extraRight.get(g.id) ?? 0);
    return {
      id: `grp:${g.id}`,
      layoutOptions: {
        "elk.padding": `[top=${GROUP_PADDING.top},left=${GROUP_PADDING.left},bottom=${GROUP_PADDING.bottom},right=${right}]`,
        "elk.spacing.nodeNode": BASE_OPTIONS["elk.spacing.nodeNode"]!,
        "elk.spacing.edgeEdge": BASE_OPTIONS["elk.spacing.edgeEdge"]!,
      },
      children: members.map((n) => ({
        id: n.id,
        width: sizes.get(n.id)!.width,
        height: sizes.get(n.id)!.height,
        layoutOptions: { "elk.partitioning.partition": String(partition) },
      })),
    };
  });

  const edges = spec.edges
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => opts.includeIntra || groupOf.get(e.from) !== groupOf.get(e.to))
    // Labels are placed after routing (placeEdgeLabels): ELK's label dummies
    // add a layer per labelled edge and made diagrams ~40% wider.
    .map(({ e, i }) => ({ id: edgeId(i), sources: [e.from], targets: [e.to] }));

  const res = (await getElk().layout({
    id: "root",
    layoutOptions: BASE_OPTIONS,
    children,
    edges,
  } as never)) as unknown as ElkNodeOut;

  const nodes = new Map<string, Box>();
  const groups = new Map<string, Box>();
  for (const g of res.children ?? []) {
    groups.set(g.id.slice(4), boxOf(g));
    for (const c of g.children ?? []) nodes.set(c.id, boxOf(c));
  }

  const elkEdges = new Map<string, { points: Point[] }>();
  const collect = (n: ElkNodeOut) => {
    for (const e of n.edges ?? []) {
      const s = e.sections?.[0];
      if (!s) continue;
      elkEdges.set(e.id, {
        points: [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map((p) => ({ x: p.x, y: p.y })),
      });
    }
    for (const c of n.children ?? []) collect(c);
  };
  collect(res);
  return { nodes, groups, elkEdges };
}

function boxOf(n: ElkNodeOut): Box {
  return { x: n.x ?? 0, y: n.y ?? 0, width: n.width ?? 0, height: n.height ?? 0 };
}

/* ------------------------------------------------------------------------- */
/* Geometry helpers                                                           */
/* ------------------------------------------------------------------------- */

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const cx = (b: Box) => b.x + b.width / 2;
const cy = (b: Box) => b.y + b.height / 2;

function overlap1d(a0: number, a1: number, b0: number, b1: number): [number, number] | null {
  const lo = Math.max(a0, b0);
  const hi = Math.min(a1, b1);
  return hi - lo > 0 ? [lo, hi] : null;
}

/**
 * Cleans an ELK polyline: rounds, removes ELK's sub-pixel jogs so every
 * segment is exactly horizontal or vertical, and drops redundant points.
 */
function tidyPolyline(points: Point[]): Point[] {
  const pts = points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const last = i === pts.length - 1;
    if (Math.abs(a.x - b.x) <= 2 && a.x !== b.x) {
      if (last) a.x = b.x;
      else b.x = a.x;
    }
    if (Math.abs(a.y - b.y) <= 2 && a.y !== b.y) {
      if (last) a.y = b.y;
      else b.y = a.y;
    }
  }
  const out: Point[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (prev && prev.x === p.x && prev.y === p.y) continue;
    out.push(p);
  }
  // Drop collinear middle points.
  for (let i = out.length - 2; i >= 1; i--) {
    const a = out[i - 1]!;
    const b = out[i]!;
    const c = out[i + 1]!;
    if ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)) out.splice(i, 1);
  }
  return out;
}

const intersects = (a: Box, b: Box, margin = 0) =>
  a.x < b.x + b.width + margin &&
  b.x < a.x + a.width + margin &&
  a.y < b.y + b.height + margin &&
  b.y < a.y + a.height + margin;

/** Length of another edge's segments that run underneath a label chip. */
function coveredLength(box: Box, segments: Array<[Point, Point]>): number {
  let total = 0;
  for (const [a, b] of segments) {
    if (a.y === b.y && a.y > box.y && a.y < box.y + box.height) {
      const o = overlap1d(Math.min(a.x, b.x), Math.max(a.x, b.x), box.x, box.x + box.width);
      if (o) total += o[1] - o[0];
    } else if (a.x === b.x && a.x > box.x && a.x < box.x + box.width) {
      const o = overlap1d(Math.min(a.y, b.y), Math.max(a.y, b.y), box.y, box.y + box.height);
      if (o) total += o[1] - o[0];
    }
  }
  return total;
}

/**
 * Places each edge label as a chip centred on its own route, choosing the
 * spot that hits no card, group name or other label, and covers as little of
 * other connectors as possible. Prefers long horizontal runs near the middle.
 */
function placeEdgeLabels(edges: LaidOutEdge[], nodes: Box[], groups: Box[]): void {
  const blocked: Box[] = [
    ...nodes,
    // Group names sit top-left in the container's padding.
    ...groups.map((g) => ({ x: g.x + 10, y: g.y + 6, width: Math.min(g.width - 20, 160), height: 28 })),
  ];
  const segmentsOf = (e: LaidOutEdge) =>
    e.points.slice(1).map((p, i) => [e.points[i]!, p] as [Point, Point]);

  for (const e of edges) {
    if (!e.edge.label) continue;
    const size = measureEdgeLabel(e.edge.label);
    const others = edges.filter((o) => o !== e).flatMap(segmentsOf);
    const own = segmentsOf(e);
    let best: { box: Box; score: number } | null = null;

    own.forEach(([a, b], si) => {
      const horizontal = a.y === b.y;
      const len = horizontal ? Math.abs(b.x - a.x) : Math.abs(b.y - a.y);
      const midIndexPenalty = Math.abs(si - (own.length - 1) / 2) * 6;
      // On the line (chip covers it), or just beside it.
      const offsets: Array<{ dx: number; dy: number; penalty: number }> = horizontal
        ? [
            { dx: 0, dy: 0, penalty: 0 },
            { dx: 0, dy: -(size.height / 2 + 3), penalty: 12 },
            { dx: 0, dy: size.height / 2 + 3, penalty: 14 },
          ]
        : [
            { dx: 0, dy: 0, penalty: 0 },
            { dx: size.width / 2 + 6, dy: 0, penalty: 12 },
            { dx: -(size.width / 2 + 6), dy: 0, penalty: 14 },
          ];
      for (const t of [0.5, 0.3, 0.7, 0.15, 0.85]) {
        for (const off of offsets) {
          const p = { x: a.x + (b.x - a.x) * t + off.dx, y: a.y + (b.y - a.y) * t + off.dy };
          const box = {
            x: Math.round(p.x - size.width / 2),
            y: Math.round(p.y - size.height / 2),
            width: size.width,
            height: size.height,
          };
          if (blocked.some((n) => intersects(box, n, 4))) continue;
          const fits = horizontal ? len >= size.width + 8 : len >= size.height + 8;
          const score =
            (horizontal ? 0 : 40) +
            (fits ? 0 : 60) +
            off.penalty +
            coveredLength(box, others) * 2 +
            Math.abs(t - 0.5) * 30 +
            midIndexPenalty;
          if (!best || score < best.score) best = { box, score };
        }
      }
    });

    if (!best) {
      // Nothing free on the route: sit just above the longest segment.
      const [a, b] = own.reduce((m, sgm) =>
        Math.abs(sgm[1].x - sgm[0].x) + Math.abs(sgm[1].y - sgm[0].y) >
        Math.abs(m[1].x - m[0].x) + Math.abs(m[1].y - m[0].y)
          ? sgm
          : m,
      );
      const p = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      best = {
        box: { x: Math.round(p.x - size.width / 2), y: Math.round(p.y - size.height - 4), ...size },
        score: Infinity,
      };
    }
    e.label = (best as { box: Box }).box;
    blocked.push(e.label);
  }
}

/* ------------------------------------------------------------------------- */
/* Intra-group routing                                                        */
/* ------------------------------------------------------------------------- */

interface IntraPlan {
  edges: Map<number, Point[]>;
  /** Lanes needed per group for edges between non-adjacent members. */
  lanes: Map<string, number>;
  /** Widest label on a lane edge per group (placed right of the lane). */
  laneLabelWidth: Map<string, number>;
}

function routeIntraGroup(
  spec: DiagramSpec,
  nodes: Map<string, Box>,
  elkEdges: Map<string, { points: Point[] }>,
): IntraPlan {
  const groupOf = new Map(spec.nodes.map((n) => [n.id, n.group]));
  const edges = new Map<number, Point[]>();
  const lanes = new Map<string, number>();
  const laneLabelWidth = new Map<string, number>();
  const membersSorted = new Map<string, string[]>();
  for (const g of spec.groups) {
    membersSorted.set(
      g.id,
      spec.nodes
        .filter((n) => n.group === g.id)
        .map((n) => n.id)
        .sort((a, b) => nodes.get(a)!.y - nodes.get(b)!.y || nodes.get(a)!.x - nodes.get(b)!.x),
    );
  }
  // Y positions already used on each node's right side, so lane stubs never
  // share an attachment point with an ELK edge (no merged connectors).
  const usedRight = new Map<string, number[]>();
  for (const { points } of elkEdges.values()) {
    for (const p of [points[0]!, points[points.length - 1]!]) {
      for (const [id, b] of nodes) {
        if (Math.abs(p.x - right(b)) <= 1 && p.y >= b.y && p.y <= bottom(b)) {
          usedRight.set(id, [...(usedRight.get(id) ?? []), p.y]);
        }
      }
    }
  }

  spec.edges.forEach((e, i) => {
    const g = groupOf.get(e.from)!;
    if (g !== groupOf.get(e.to)) return;
    const a = nodes.get(e.from)!;
    const b = nodes.get(e.to)!;
    const order = membersSorted.get(g)!;
    const ia = order.indexOf(e.from);
    const ib = order.indexOf(e.to);

    const xo = overlap1d(a.x, right(a), b.x, right(b));
    const between = order.slice(Math.min(ia, ib) + 1, Math.max(ia, ib));
    const yGapClear = between.every((id) => {
      const n = nodes.get(id)!;
      return !xo || !overlap1d(n.x, right(n), xo[0], xo[1]);
    });
    if (xo && xo[1] - xo[0] >= 24 && yGapClear && (bottom(a) <= b.y || bottom(b) <= a.y)) {
      // Straight vertical drop through the overlap.
      const x = Math.round((xo[0] + xo[1]) / 2);
      const down = bottom(a) <= b.y;
      edges.set(i, [
        { x, y: down ? bottom(a) : a.y },
        { x, y: down ? b.y : bottom(b) },
      ]);
      return;
    }
    const yo = overlap1d(a.y, bottom(a), b.y, bottom(b));
    if (yo && yo[1] - yo[0] >= 24 && (right(a) <= b.x || right(b) <= a.x)) {
      const y = Math.round((yo[0] + yo[1]) / 2);
      const toRight = right(a) <= b.x;
      edges.set(i, [
        { x: toRight ? right(a) : a.x, y },
        { x: toRight ? b.x : right(b), y },
      ]);
      return;
    }
    // Lane in the group's right padding.
    const lane = lanes.get(g) ?? 0;
    lanes.set(g, lane + 1);
    if (e.label) {
      laneLabelWidth.set(g, Math.max(laneLabelWidth.get(g) ?? 0, measureEdgeLabel(e.label).width));
    }
    const span = order.slice(Math.min(ia, ib), Math.max(ia, ib) + 1).map((id) => nodes.get(id)!);
    const memberRight = Math.max(...order.map((id) => right(nodes.get(id)!)));
    const laneX = Math.round(Math.max(memberRight, ...span.map(right)) + LANE_INSET + lane * LANE_GAP);
    const portY = (id: string, box: Box) => {
      const used = usedRight.get(id) ?? [];
      const fractions = [0.5, 0.72, 0.28, 0.86, 0.14];
      let best = fractions[0]!;
      let bestDist = -1;
      for (const f of fractions) {
        const y = box.y + box.height * f;
        const d = used.length ? Math.min(...used.map((u) => Math.abs(u - y))) : Infinity;
        if (d >= 12) {
          best = f;
          break;
        }
        if (d > bestDist) {
          best = f;
          bestDist = d;
        }
      }
      const y = Math.round(box.y + box.height * best);
      usedRight.set(id, [...used, y]);
      return y;
    };
    const ya = portY(e.from, a);
    const yb = portY(e.to, b);
    edges.set(i, [
      { x: right(a), y: ya },
      { x: laneX, y: ya },
      { x: laneX, y: yb },
      { x: right(b), y: yb },
    ]);
  });
  return { edges, lanes, laneLabelWidth };
}

/* ------------------------------------------------------------------------- */
/* Public entry                                                               */
/* ------------------------------------------------------------------------- */

interface Candidate {
  layout: DiagramLayout;
  aspect: number;
}

async function buildCandidate(
  spec: DiagramSpec,
  orderedGroups: DiagramGroup[],
  sizes: Map<string, { width: number; height: number }>,
  includeIntra: boolean,
): Promise<Candidate> {
  const ranks = rankGroups(spec);
  let run = await runElk(spec, orderedGroups, ranks, sizes, { includeIntra, extraRight: new Map() });
  let intra: IntraPlan = { edges: new Map(), lanes: new Map(), laneLabelWidth: new Map() };
  if (!includeIntra) {
    intra = routeIntraGroup(spec, run.nodes, run.elkEdges);
    if (intra.lanes.size > 0) {
      // Reserve the lanes inside the group padding and lay out again.
      const extraRight = new Map(
        [...intra.lanes].map(([g, n]) => {
          const labelW = intra.laneLabelWidth.get(g);
          return [g, LANE_INSET + n * LANE_GAP + (labelW ? labelW + 6 : 0)];
        }),
      );
      run = await runElk(spec, orderedGroups, ranks, sizes, { includeIntra, extraRight });
      intra = routeIntraGroup(spec, run.nodes, run.elkEdges);
    }
  }

  const groupOf = new Map(spec.nodes.map((n) => [n.id, n.group]));
  const edges: LaidOutEdge[] = [];
  spec.edges.forEach((e, i) => {
    const raw = run.elkEdges.get(edgeId(i))?.points ?? intra.edges.get(i);
    if (!raw) return;
    edges.push({ id: edgeId(i), edge: e, points: tidyPolyline(raw) });
  });
  placeEdgeLabels(edges, [...run.nodes.values()], [...run.groups.values()]);

  // Groups: ELK box, widened if a lane needs more room than ELK reserved.
  const groups: LaidOutGroup[] = orderedGroups
    .filter((g) => run.groups.has(g.id))
    .map((g) => {
      const box = { ...run.groups.get(g.id)! };
      for (const e of edges) {
        const i = Number(e.id.slice(1));
        if (!intra.edges.has(i) || groupOf.get(e.edge.from) !== g.id) continue;
        const maxX = Math.max(...e.points.map((p) => p.x), e.label ? right(e.label) : -Infinity);
        if (maxX + 10 > right(box)) box.width = maxX + 10 - box.x;
      }
      return { id: g.id, group: g, ...roundBox(box) };
    });

  // Draw order: by ELK layer (x), then top to bottom.
  const nodes: LaidOutNode[] = spec.nodes
    .map((n) => ({ id: n.id, node: n, order: 0, ...roundBox(run.nodes.get(n.id)!) }))
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .map((n, i) => ({ ...n, order: i }));

  const bounds = unionBox([
    ...groups,
    ...nodes,
    ...edges.flatMap((e) => (e.label ? [e.label] : [])),
  ]);
  const layout: DiagramLayout = {
    nodes,
    groups,
    edges,
    bounds,
    variant: includeIntra ? "spread" : "columns",
  };
  return { layout, aspect: bounds.width / Math.max(1, bounds.height) };
}

function roundBox(b: Box): Box {
  return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) };
}

export function unionBox(boxes: Box[]): Box {
  if (boxes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map(right));
  const y1 = Math.max(...boxes.map(bottom));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Moves a layout so its top-left corner sits at `origin`. */
export function translateLayout(layout: DiagramLayout, origin: Point): DiagramLayout {
  const dx = Math.round(origin.x - layout.bounds.x);
  const dy = Math.round(origin.y - layout.bounds.y);
  const mv = <T extends Box>(b: T): T => ({ ...b, x: b.x + dx, y: b.y + dy });
  return {
    ...layout,
    nodes: layout.nodes.map(mv),
    groups: layout.groups.map(mv),
    edges: layout.edges.map((e) => ({
      ...e,
      points: e.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      ...(e.label ? { label: mv(e.label) } : {}),
    })),
    bounds: mv(layout.bounds),
  };
}

/**
 * Lays out a repaired diagram spec. Coordinates are absolute, with the
 * diagram's top-left corner at `origin`.
 */
export async function layoutDiagram(
  spec: DiagramSpec,
  origin: Point = { x: 0, y: 0 },
  /** Pre-measured card sizes (the Wave 1 engine passes its own). */
  measured?: ReadonlyMap<string, { width: number; height: number }>,
): Promise<DiagramLayout> {
  const sizes = new Map(spec.nodes.map((n) => [n.id, measured?.get(n.id) ?? measureDiagramNode(n)]));
  const orderedGroups = orderGroups(spec);

  let best = await buildCandidate(spec, orderedGroups, sizes, false);
  const tall = best.layout.bounds.height / Math.max(1, best.layout.bounds.width) > TALL_RATIO;
  const hasIntra = spec.edges.some(
    (e) => spec.nodes.find((n) => n.id === e.from)?.group === spec.nodes.find((n) => n.id === e.to)?.group,
  );
  if (tall && hasIntra) {
    const spread = await buildCandidate(spec, orderedGroups, sizes, true);
    const score = (c: Candidate) => Math.abs(Math.log(c.aspect / TARGET_ASPECT));
    if (score(spread) < score(best)) best = spread;
  }
  return translateLayout(best.layout, origin);
}

/** Centre point helper re-exported for render/session code. */
export function boxCenter(b: Box): Point {
  return { x: cx(b), y: cy(b) };
}
