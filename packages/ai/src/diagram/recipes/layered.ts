/**
 * ELK layered recipe (§7) for architecture, flowchart, ER, hierarchy,
 * argument map and concept map. Groups become containers (INCLUDE_CHILDREN)
 * ordered along the flow with partitions. Every edge is routed orthogonally
 * by ELK; labels are placed afterwards on the route.
 */
import ELK from "elkjs/lib/elk.bundled.js";
import type { CanvasTheme } from "@sketchdoc/core/canvas-theme";
import type { Diagram } from "@sketchdoc/core/diagram";
import { DIAGRAM_KIND_SPECS } from "@sketchdoc/core/diagram";
import { groupLabelBox, GROUP_PAD, makeCard, placeEdgeLabels, separateEndpoints, edgeId, type RecipeOutput } from "../layout-common";
import { roundBox, tidyPolyline, unionBox } from "../geometry";
import { layoutDiagram as layoutColumns } from "../../layout";
import type { DiagramSpec } from "../../schema";
import type { Box, LaidOutEdge, LaidOutGroup, LaidOutNode, Point } from "../types";

type Direction = "RIGHT" | "DOWN";

interface ElkSection {
  startPoint: Point;
  endPoint: Point;
  bendPoints?: Point[];
}
interface ElkOut {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: ElkOut[];
  edges?: Array<{ id: string; sections?: ElkSection[] }>;
}

let elk: InstanceType<typeof ELK> | null = null;
const getElk = () => (elk ??= new ELK());

const box = (n: ElkOut): Box => ({ x: n.x ?? 0, y: n.y ?? 0, width: n.width ?? 0, height: n.height ?? 0 });

function baseOptions(direction: Direction, spread: boolean): Record<string, string> {
  return {
    "elk.algorithm": "layered",
    "elk.direction": direction,
    "elk.hierarchyHandling": "INCLUDE_CHILDREN",
    "elk.edgeRouting": "ORTHOGONAL",
    "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
    "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
    "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
    "elk.spacing.nodeNode": spread ? "56" : "40",
    "elk.layered.spacing.nodeNodeBetweenLayers": spread ? "110" : "90",
    "elk.spacing.edgeEdge": "14",
    "elk.spacing.edgeNode": "24",
    "elk.layered.spacing.edgeNodeBetweenLayers": "24",
    "elk.partitioning.activate": "true",
    "elk.json.edgeCoords": "ROOT",
    "elk.json.shapeCoords": "ROOT",
  };
}

/** Flow rank per group: longest path over the group graph, back edges ignored. */
function rankGroups(d: Diagram): Map<string, number> {
  const groupOf = new Map(d.nodes.map((n) => [n.id, n.group]));
  const out = new Map<string, Set<string>>(d.groups.map((g) => [g.id, new Set()]));
  for (const e of d.edges) {
    const a = groupOf.get(e.from);
    const b = groupOf.get(e.to);
    if (a && b && a !== b) out.get(a)?.add(b);
  }
  const state = new Map<string, number>();
  const dag = new Map<string, string[]>(d.groups.map((g) => [g.id, []]));
  const visit = (g: string) => {
    state.set(g, 1);
    for (const n of out.get(g) ?? []) {
      const s = state.get(n) ?? 0;
      if (s === 1) continue;
      dag.get(g)!.push(n);
      if (s === 0) visit(n);
    }
    state.set(g, 2);
  };
  for (const g of d.groups) if (!state.get(g.id)) visit(g.id);
  const rank = new Map(d.groups.map((g) => [g.id, 0]));
  for (let i = 0; i < d.groups.length; i++) {
    for (const [g, nexts] of dag) for (const n of nexts) rank.set(n, Math.max(rank.get(n)!, rank.get(g)! + 1));
  }
  return rank;
}

export function layeredDirection(d: Diagram): Direction {
  if (d.kind === "hierarchy" || d.kind === "argumentMap" || d.kind === "conceptMap") return "DOWN";
  if (d.kind === "flowchart" && d.nodes.filter((n) => n.role === "decision").length > 3) return "DOWN";
  return "RIGHT";
}

async function run(d: Diagram, cards: Map<string, LaidOutNode>, direction: Direction, spread: boolean): Promise<RecipeOutput> {
  const grouped = DIAGRAM_KIND_SPECS[d.kind].groups !== "none" && d.groups.length > 0;
  const ranks = grouped ? rankGroups(d) : new Map<string, number>();
  const usePartitions = grouped && direction === "RIGHT";

  const leaf = (id: string, partition?: number) => ({
    id,
    width: cards.get(id)!.width,
    height: cards.get(id)!.height,
    ...(partition !== undefined && usePartitions ? { layoutOptions: { "elk.partitioning.partition": String(partition) } } : {}),
  });

  const children = grouped
    ? [
        ...d.groups.map((g) => ({
          id: `grp:${g.id}`,
          layoutOptions: {
            "elk.padding": `[top=${GROUP_PAD.top},left=${GROUP_PAD.left},bottom=${GROUP_PAD.bottom},right=${GROUP_PAD.right}]`,
            ...(usePartitions ? { "elk.partitioning.partition": String(ranks.get(g.id) ?? 0) } : {}),
          },
          children: d.nodes.filter((n) => n.group === g.id).map((n) => leaf(n.id, ranks.get(g.id) ?? 0)),
        })),
        ...d.nodes.filter((n) => !n.group).map((n) => leaf(n.id, 0)),
      ]
    : d.nodes.map((n) => leaf(n.id));

  const graph = {
    id: "root",
    layoutOptions: { ...baseOptions(direction, spread), ...(usePartitions ? {} : { "elk.partitioning.activate": "false" }) },
    children,
    edges: d.edges.map((e, i) => ({ id: edgeId(i), sources: [e.from], targets: [e.to] })),
  };
  // elkjs types its input loosely; the shape above is the documented JSON format.
  const res = (await getElk().layout(graph as never)) as unknown as ElkOut;

  const nodeBoxes = new Map<string, Box>();
  const groupBoxes = new Map<string, Box>();
  const sections = new Map<string, Point[]>();
  const collect = (n: ElkOut) => {
    for (const c of n.children ?? []) {
      if (c.id.startsWith("grp:")) groupBoxes.set(c.id.slice(4), box(c));
      else nodeBoxes.set(c.id, box(c));
      collect(c);
    }
    for (const e of n.edges ?? []) {
      const s = e.sections?.[0];
      if (s) sections.set(e.id, [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]);
    }
  };
  collect(res);

  const nodes: LaidOutNode[] = d.nodes.map((n) => ({ ...cards.get(n.id)!, ...roundBox(nodeBoxes.get(n.id)!) }));
  const nodeMap = new Map(nodes.map((n) => [n.id, n as Box]));
  const edges: LaidOutEdge[] = [];
  d.edges.forEach((e, i) => {
    const pts = sections.get(edgeId(i));
    if (!pts) return;
    edges.push({ id: edgeId(i), edge: { ...e }, points: tidyPolyline(pts), orthogonal: true, fromElement: e.from, toElement: e.to });
  });
  separateEndpoints(edges, nodeMap);

  const groups: LaidOutGroup[] = grouped
    ? d.groups
        .filter((g) => groupBoxes.has(g.id))
        .map((g) => {
          const b = roundBox(groupBoxes.get(g.id)!);
          return { id: g.id, group: g, ...b, container: true, labelBox: groupLabelBox(b) };
        })
    : [];

  return {
    recipe: d.kind === "hierarchy" || d.kind === "argumentMap" || d.kind === "conceptMap" ? "tree" : "layered",
    nodes,
    groups,
    edges,
    decorations: [],
    drawOrder: [...nodes].sort((a, b) => (direction === "RIGHT" ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x)).map((n) => n.id),
  };
}

const TALL = 1.4;
const TARGET = 1.6;

/**
 * Grouped left-to-right diagrams use the proven column layout from Phase 1
 * (`../../layout.ts`): ELK places the groups, edges inside a group are routed
 * in the group's own lane so each group stays a compact column.
 */
async function columns(d: Diagram, cards: Map<string, LaidOutNode>): Promise<RecipeOutput> {
  const spec = {
    title: d.title,
    groups: d.groups,
    // `type` only feeds the old measuring, which `sizes` overrides.
    nodes: d.nodes.map((n) => ({ id: n.id, label: n.label, type: "service" as const, group: n.group ?? "other" })),
    edges: d.edges.map((e) => ({ from: e.from, to: e.to, kind: e.style === "dashed" ? ("async" as const) : ("sync" as const), ...(e.label ? { label: e.label } : {}) })),
  } satisfies DiagramSpec;
  if (spec.nodes.some((n) => n.group === "other") && !spec.groups.some((g) => g.id === "other")) spec.groups = [...spec.groups, { id: "other", label: "Other" }];
  const out = await layoutColumns(spec, { x: 0, y: 0 }, new Map([...cards].map(([id, c]) => [id, { width: c.width, height: c.height }])));
  const nodes = out.nodes.map((n) => ({ ...cards.get(n.id)!, x: n.x, y: n.y, width: n.width, height: n.height }));
  const edges: LaidOutEdge[] = out.edges.map((e) => {
    const i = Number(e.id.slice(1));
    const edge = d.edges[i]!;
    return { id: edgeId(i), edge: { ...edge }, points: e.points, orthogonal: true, fromElement: edge.from, toElement: edge.to, ...(e.label ? { label: e.label } : {}) };
  });
  const groups: LaidOutGroup[] = out.groups.map((g) => {
    const b = { x: g.x, y: g.y, width: g.width, height: g.height };
    return { id: g.id, group: d.groups.find((x) => x.id === g.id) ?? g.group, ...b, container: true, labelBox: groupLabelBox(b) };
  });
  return { recipe: "layered", nodes, groups, edges, decorations: [], drawOrder: [...out.nodes].sort((a, b) => a.order - b.order).map((n) => n.id) };
}

export async function layeredRecipe(d: Diagram, theme: CanvasTheme): Promise<RecipeOutput> {
  const cards = new Map(d.nodes.map((n) => [n.id, makeCard(n, d, {}, theme)]));
  const primary = layeredDirection(d);
  const grouped = DIAGRAM_KIND_SPECS[d.kind].groups !== "none" && d.groups.length > 0;
  if (grouped && primary === "RIGHT") return columns(d, cards);
  const candidates = [await run(d, cards, primary, false)];
  const aspect = (o: RecipeOutput) => {
    const b = unionBox([...o.nodes, ...o.groups]);
    return b.width / Math.max(1, b.height);
  };
  const a0 = aspect(candidates[0]!);
  // Too tall (or, for trees, far too wide): try the other direction and keep the closer to a landscape screen.
  if (1 / a0 > TALL || a0 > 3.2) candidates.push(await run(d, cards, primary === "RIGHT" ? "DOWN" : "RIGHT", false));
  const score = (o: RecipeOutput) => Math.abs(Math.log(aspect(o) / TARGET));
  const best = candidates.reduce((a, b) => (score(b) < score(a) ? b : a));
  const blocked = [...best.nodes, ...best.groups.map((g) => g.labelBox)];
  placeEdgeLabels(best.edges, blocked, theme);
  return best;
}

