/**
 * Grid recipes.
 * - matrix: SWOT and 2×2 as a fixed 2×2 grid of titled boxes (axis labels
 *   from `axes`); pros/cons and comparisons as one column per box.
 * - journey: one column per stage, rows by role (touchpoint, action,
 *   thought, pain point, opportunity), aligned across stages.
 */
import type { CanvasTheme } from "@sketchdoc/core/canvas-theme";
import type { Diagram } from "@sketchdoc/core/diagram";
import { bottom, right } from "../geometry";
import { GROUP_PAD, groupLabelBox, makeCard, type RecipeOutput } from "../layout-common";
import { textBox } from "../measure";
import type { LaidOutDecoration, LaidOutGroup, LaidOutNode } from "../types";

const CELL_GAP = 24;
const STACK_GAP = 16;
const MIN_CELL_W = 220;
const MIN_CELL_H = 96;

export function matrixRecipe(d: Diagram, theme: CanvasTheme): RecipeOutput {
  const swotLike = d.groups.length === 4 && (d.nodes.some((n) => ["strength", "weakness", "opportunity", "threat"].includes(n.role)) || !!d.axes);
  const cols = swotLike ? 2 : Math.min(d.groups.length, 6);
  const raw = new Map(d.nodes.map((n) => [n.id, makeCard(n, d, {}, theme)]));
  const cardW = Math.max(MIN_CELL_W, ...[...raw.values()].map((c) => c.width));
  // Same width for every card so the grid reads as a table.
  const cards = new Map(d.nodes.map((n) => [n.id, makeCard(n, d, { minWidth: cardW, maxWidth: cardW }, theme)]));
  const members = (gid: string) => d.nodes.filter((n) => n.group === gid).map((n) => cards.get(n.id)!);
  const stackH = (list: LaidOutNode[]) => list.reduce((s, c) => s + c.height, 0) + Math.max(0, list.length - 1) * STACK_GAP;
  const cellInnerH = Math.max(MIN_CELL_H, ...d.groups.map((g) => stackH(members(g.id))));
  const cellW = cardW + GROUP_PAD.left + GROUP_PAD.right;
  const cellH = cellInnerH + GROUP_PAD.top + GROUP_PAD.bottom;

  const axisSpace = d.axes && swotLike ? 40 : 0;
  const groups: LaidOutGroup[] = [];
  const nodes: LaidOutNode[] = [];
  d.groups.forEach((g, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const b = { x: axisSpace + col * (cellW + CELL_GAP), y: row * (cellH + CELL_GAP), width: cellW, height: cellH };
    groups.push({ id: g.id, group: g, ...b, container: true, labelBox: groupLabelBox(b) });
    let y = b.y + GROUP_PAD.top;
    for (const c of members(g.id)) {
      c.x = b.x + GROUP_PAD.left;
      c.y = y;
      y += c.height + STACK_GAP;
      nodes.push(c);
    }
  });

  const decorations: LaidOutDecoration[] = [];
  if (d.axes && swotLike) {
    const gridRight = Math.max(...groups.map(right));
    const gridBottom = Math.max(...groups.map(bottom));
    const yLine = gridBottom + 16;
    decorations.push({
      id: "axis-x",
      kind: "line",
      box: { x: axisSpace, y: yLine, width: gridRight - axisSpace, height: 0 },
      points: [
        { x: axisSpace, y: yLine },
        { x: gridRight, y: yLine },
      ],
      arrowhead: true,
    });
    const xt = textBox(`${d.axes.x} →`, 0, 0, theme.font.groupSize, 600);
    decorations.push({ id: "axis-x-label", kind: "text", box: { ...xt, x: Math.round((axisSpace + gridRight - xt.width) / 2), y: yLine + 8 }, text: `${d.axes.x} →`, solid: true });
    decorations.push({
      id: "axis-y",
      kind: "line",
      box: { x: 16, y: 0, width: 0, height: gridBottom },
      points: [
        { x: 16, y: gridBottom },
        { x: 16, y: 0 },
      ],
      arrowhead: true,
    });
    const yt = textBox(`↑ ${d.axes.y}`, 0, 0, theme.font.groupSize, 600);
    decorations.push({ id: "axis-y-label", kind: "text", box: { ...yt, x: 0, y: -yt.height - 8 }, text: `↑ ${d.axes.y}`, solid: true });
  }
  return { recipe: "matrix", nodes, groups, edges: [], decorations, drawOrder: nodes.map((n) => n.id) };
}

const JOURNEY_ROWS = ["touchpoint", "action", "thought", "pain", "opportunity", "question"] as const;
const ROW_TITLES: Record<string, string> = {
  touchpoint: "Touchpoints",
  action: "Doing",
  thought: "Thinking",
  pain: "Pain points",
  opportunity: "Ideas",
  question: "Questions",
};
const STAGE_GAP = 56;
const ROW_HEAD_W = 120;

export function journeyRecipe(d: Diagram, theme: CanvasTheme): RecipeOutput {
  const raw = d.nodes.map((n) => makeCard(n, d, {}, theme));
  const cardW = Math.max(180, ...raw.map((c) => c.width));
  const cards = new Map(d.nodes.map((n) => [n.id, makeCard(n, d, { minWidth: cardW, maxWidth: cardW }, theme)]));
  const rows = JOURNEY_ROWS.filter((r) => d.nodes.some((n) => n.role === r));
  const at = (gid: string, role: string) => d.nodes.filter((n) => n.group === gid && n.role === role).map((n) => cards.get(n.id)!);
  const rowH = rows.map((r) =>
    Math.max(...d.groups.map((g) => at(g.id, r).reduce((s, c) => s + c.height, 0) + Math.max(0, at(g.id, r).length - 1) * STACK_GAP)),
  );
  const colW = cardW + GROUP_PAD.left + GROUP_PAD.right;
  const innerH = rowH.reduce((s, h) => s + h, 0) + Math.max(0, rows.length - 1) * CELL_GAP;
  const colH = innerH + GROUP_PAD.top + GROUP_PAD.bottom;

  const groups: LaidOutGroup[] = [];
  const nodes: LaidOutNode[] = [];
  const decorations: LaidOutDecoration[] = [];
  d.groups.forEach((g, i) => {
    const b = { x: ROW_HEAD_W + i * (colW + STAGE_GAP), y: 0, width: colW, height: colH };
    groups.push({ id: g.id, group: g, ...b, container: true, labelBox: groupLabelBox(b) });
    let y = GROUP_PAD.top;
    rows.forEach((r, ri) => {
      let yy = y;
      for (const c of at(g.id, r)) {
        c.x = b.x + GROUP_PAD.left;
        c.y = yy;
        yy += c.height + STACK_GAP;
        nodes.push(c);
      }
      y += rowH[ri]! + CELL_GAP;
    });
    if (i > 0) {
      const x0 = b.x - STAGE_GAP + 10;
      decorations.push({
        id: `stage-arrow-${i}`,
        kind: "line",
        box: { x: x0, y: 22, width: STAGE_GAP - 20, height: 0 },
        points: [
          { x: x0, y: 22 },
          { x: b.x - 10, y: 22 },
        ],
        arrowhead: true,
      });
    }
  });
  let y = GROUP_PAD.top;
  rows.forEach((r, ri) => {
    const t = textBox(ROW_TITLES[r]!, 0, y + 4, theme.font.roleSize + 1, 600, theme.font.mono);
    decorations.push({ id: `row-${r}`, kind: "text", box: { ...t, width: Math.min(t.width, ROW_HEAD_W - 12) }, text: ROW_TITLES[r]!, fontSize: theme.font.roleSize + 1, solid: true });
    y += rowH[ri]! + CELL_GAP;
  });
  const order = d.groups.flatMap((g) => nodes.filter((n) => n.node.group === g.id).map((n) => n.id));
  return { recipe: "journey", nodes, groups, edges: [], decorations, drawOrder: order };
}
