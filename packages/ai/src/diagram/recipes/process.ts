/**
 * Process recipe: steps in reading order, left to right, wrapping into rows
 * of at most 5. Inputs hang above their step, outputs and questions below.
 */
import type { CanvasTheme } from "@sketchdoc/core/canvas-theme";
import type { Diagram } from "@sketchdoc/core/diagram";
import { bottom, cx, cy, right } from "../geometry";
import { edgeId, makeCard, placeEdgeLabels, type RecipeOutput } from "../layout-common";
import type { LaidOutEdge, LaidOutNode, Point } from "../types";

const PER_ROW = 5;
const COL_GAP = 64;
const ROW_GAP = 72;
const SAT_GAP = 48;

export function processRecipe(d: Diagram, theme: CanvasTheme): RecipeOutput {
  const chainIds = new Set<string>();
  // The chain is every node that is linked to another chain node, in node order (repair sorted it).
  for (const e of d.edges) {
    const a = d.nodes.find((n) => n.id === e.from)!;
    const b = d.nodes.find((n) => n.id === e.to)!;
    if ((a.role === "step" || a.role === "condition") && (b.role === "step" || b.role === "condition")) {
      chainIds.add(a.id);
      chainIds.add(b.id);
    }
  }
  if (chainIds.size === 0) for (const n of d.nodes) if (n.role === "step" || n.role === "condition") chainIds.add(n.id);
  const chain = d.nodes.filter((n) => chainIds.has(n.id));
  const steps = chain.map((n, i) => makeCard(n, d, { tag: n.role === "condition" ? "condition" : `step ${i + 1}` }, theme));
  const stepById = new Map(steps.map((s) => [s.id, s]));

  // Satellites per step.
  const above = new Map<string, LaidOutNode[]>();
  const below = new Map<string, LaidOutNode[]>();
  const satEdges = new Map<string, number>();
  d.edges.forEach((e, i) => {
    const satId = chainIds.has(e.from) ? (chainIds.has(e.to) ? null : e.to) : e.from;
    if (!satId) return;
    const stepId = satId === e.from ? e.to : e.from;
    const sat = d.nodes.find((n) => n.id === satId)!;
    const card = makeCard(sat, d, {}, theme);
    const list = sat.role === "input" ? above : below;
    list.set(stepId, [...(list.get(stepId) ?? []), card]);
    satEdges.set(satId, i);
  });

  const rows = Math.ceil(steps.length / PER_ROW);
  const perRow = Math.ceil(steps.length / rows);
  const nodes: LaidOutNode[] = [];
  const rowOf = new Map<string, number>();
  const rowTop: number[] = [];
  const rowBottom: number[] = [];
  const rowRight: number[] = [];
  let y = 0;
  const slotW = (s: LaidOutNode) => {
    const sats = [...(above.get(s.id) ?? []), ...(below.get(s.id) ?? [])];
    const aboveW = (above.get(s.id) ?? []).reduce((w, c) => w + c.width, 0) + Math.max(0, (above.get(s.id)?.length ?? 0) - 1) * 16;
    const belowW = (below.get(s.id) ?? []).reduce((w, c) => w + c.width, 0) + Math.max(0, (below.get(s.id)?.length ?? 0) - 1) * 16;
    return sats.length ? Math.max(s.width, aboveW, belowW) : s.width;
  };
  for (let r = 0; r < rows; r++) {
    const rowSteps = steps.slice(r * perRow, (r + 1) * perRow);
    const aboveH = Math.max(0, ...rowSteps.map((s) => Math.max(0, ...(above.get(s.id) ?? []).map((c) => c.height))));
    const belowH = Math.max(0, ...rowSteps.map((s) => Math.max(0, ...(below.get(s.id) ?? []).map((c) => c.height))));
    const stepH = Math.max(...rowSteps.map((s) => s.height));
    const midY = y + (aboveH ? aboveH + SAT_GAP : 0) + stepH / 2;
    let x = 0;
    rowTop[r] = y;
    for (const s of rowSteps) {
      rowOf.set(s.id, r);
      const w = slotW(s);
      s.x = Math.round(x + (w - s.width) / 2);
      s.y = Math.round(midY - s.height / 2);
      nodes.push(s);
      const place = (list: LaidOutNode[] | undefined, top: boolean) => {
        if (!list?.length) return;
        const total = list.reduce((t, c) => t + c.width, 0) + (list.length - 1) * 16;
        let sx = x + (w - total) / 2;
        for (const c of list) {
          c.x = Math.round(sx);
          c.y = Math.round(top ? s.y - SAT_GAP - c.height : bottom(s) + SAT_GAP);
          sx += c.width + 16;
          nodes.push(c);
        }
      };
      place(above.get(s.id), true);
      place(below.get(s.id), false);
      x += w + COL_GAP;
    }
    rowRight[r] = x - COL_GAP;
    rowBottom[r] = midY + stepH / 2 + (belowH ? SAT_GAP + belowH : 0);
    y = rowBottom[r]! + ROW_GAP;
  }

  const edges: LaidOutEdge[] = [];
  d.edges.forEach((e, i) => {
    const a = nodes.find((n) => n.id === e.from)!;
    const b = nodes.find((n) => n.id === e.to)!;
    let points: Point[];
    if (stepById.has(a.id) && stepById.has(b.id)) {
      const sameRow = rowOf.get(a.id) === rowOf.get(b.id);
      if (sameRow && a.x < b.x) {
        const yy = Math.round((Math.max(a.y, b.y) + Math.min(bottom(a), bottom(b))) / 2);
        points = [
          { x: right(a), y: yy },
          { x: b.x, y: yy },
        ];
      } else {
        // Row change: leave from the right side, down the right margin, left along the gutter, down into the next row.
        const r = rowOf.get(a.id)!;
        const gutter = Math.round(rowBottom[r]! + ROW_GAP / 2);
        const sx = Math.round(rowRight[r]! + 28);
        const ay = Math.round(cy(a));
        const bx = Math.round(cx(b));
        points = [
          { x: right(a), y: ay },
          { x: sx, y: ay },
          { x: sx, y: gutter },
          { x: bx, y: gutter },
          { x: bx, y: b.y },
        ];
        if (above.get(b.id)?.length) {
          // Inputs sit above the next step: come in from its left side.
          const lx = Math.round(Math.min(b.x, ...above.get(b.id)!.map((c) => c.x)) - 28);
          const by = Math.round(cy(b));
          points = [...points.slice(0, 3), { x: lx, y: gutter }, { x: lx, y: by }, { x: b.x, y: by }];
        }
      }
    } else {
      // Satellite: vertical link with a jog if it is not straight above/below.
      const sat = stepById.has(a.id) ? b : a;
      const step = sat === a ? b : a;
      const satX = Math.round(cx(sat));
      const stepX = Math.round(Math.max(step.x + 12, Math.min(right(step) - 12, satX)));
      const satAbove = sat.y < step.y;
      const midY = Math.round(satAbove ? bottom(sat) + SAT_GAP / 2 : sat.y - SAT_GAP / 2);
      const satP = { x: satX, y: satAbove ? bottom(sat) : sat.y };
      const stepP = { x: stepX, y: satAbove ? step.y : bottom(step) };
      const path = satX === stepX ? [satP, stepP] : [satP, { x: satX, y: midY }, { x: stepX, y: midY }, stepP];
      points = sat === a ? path : [...path].reverse();
    }
    edges.push({ id: edgeId(i), edge: { ...e }, points, orthogonal: true, fromElement: e.from, toElement: e.to });
  });
  placeEdgeLabels(edges, nodes, theme);
  return {
    recipe: "process",
    nodes,
    groups: [],
    edges,
    decorations: [],
    drawOrder: [...steps.map((s) => s.id), ...nodes.filter((n) => !stepById.has(n.id)).map((n) => n.id)],
  };
}
