/**
 * Sequence recipe: participants as header cards in a row, dashed lifelines,
 * messages top to bottom in order. Each message runs between two activation
 * bars (small rects on the lifelines), and its arrow binds to those bars.
 */
import type { CanvasTheme } from "@sketchdoc/core/canvas-theme";
import type { Diagram } from "@sketchdoc/core/diagram";
import { bottom, cx } from "../geometry";
import { edgeId, makeCard, type RecipeOutput } from "../layout-common";
import { measureEdgeLabel } from "../measure";
import type { LaidOutDecoration, LaidOutEdge, LaidOutNode } from "../types";

const MIN_GAP = 72;
const FIRST = 48;
const ROW = 64;
const BAR_W = 12;
const BAR_H = 30;

export function sequenceRecipe(d: Diagram, theme: CanvasTheme): RecipeOutput {
  const cards = d.nodes.map((n) => makeCard(n, d, {}, theme));
  const index = new Map(cards.map((c, i) => [c.id, i]));
  const messages = [...d.edges].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  // Gap between neighbours: wide enough for the widest label between them.
  const gaps = cards.slice(1).map(() => MIN_GAP);
  for (const m of messages) {
    if (!m.label) continue;
    const i = index.get(m.from)!;
    const j = index.get(m.to)!;
    const lo = Math.min(i, j);
    const hi = Math.max(i, j);
    const need = measureEdgeLabel(m.label, theme).width + 40;
    // Spread the need over the gaps the message crosses (centres to centres).
    const have = cards.slice(lo, hi + 1).reduce((s, c, k) => s + (k === 0 || k === hi - lo ? c.width / 2 : c.width), 0) + gaps.slice(lo, hi).reduce((s, g) => s + g, 0);
    if (need > have) {
      const extra = Math.ceil((need - have) / (hi - lo));
      for (let k = lo; k < hi; k++) gaps[k] = gaps[k]! + extra;
    }
  }
  let x = 0;
  const headerH = Math.max(...cards.map((c) => c.height));
  cards.forEach((c, i) => {
    c.x = x;
    c.y = headerH - c.height;
    x += c.width + (gaps[i] ?? 0);
  });

  const top = headerH;
  const endY = top + FIRST + messages.length * ROW;
  const decorations: LaidOutDecoration[] = cards.map((c) => ({
    id: `life-${c.id}`,
    kind: "line",
    box: { x: Math.round(cx(c)), y: bottom(c), width: 0, height: endY - bottom(c) },
    points: [
      { x: Math.round(cx(c)), y: bottom(c) },
      { x: Math.round(cx(c)), y: endY },
    ],
    dashed: true,
  }));

  const edges: LaidOutEdge[] = [];
  messages.forEach((m, k) => {
    const a = cards[index.get(m.from)!]!;
    const b = cards[index.get(m.to)!]!;
    const y = top + FIRST + k * ROW + ROW / 2;
    const bar = (c: LaidOutNode, role: "from" | "to") => {
      const id = `bar-${k}-${role}-${c.id}`;
      decorations.push({
        id,
        kind: "bar",
        box: { x: Math.round(cx(c) - BAR_W / 2), y: Math.round(y - BAR_H / 2), width: BAR_W, height: BAR_H },
        bindable: true,
        tone: "accent",
      });
      return id;
    };
    const fromBar = bar(a, "from");
    const toBar = bar(b, "to");
    const right = cx(b) > cx(a);
    const sx = Math.round(cx(a) + (right ? BAR_W / 2 : -BAR_W / 2));
    const ex = Math.round(cx(b) + (right ? -BAR_W / 2 : BAR_W / 2));
    const e: LaidOutEdge = {
      id: edgeId(d.edges.indexOf(m)),
      edge: { ...m },
      points: [
        { x: sx, y: Math.round(y) },
        { x: ex, y: Math.round(y) },
      ],
      orthogonal: true,
      fromElement: fromBar,
      toElement: toBar,
    };
    if (m.label) {
      const size = measureEdgeLabel(m.label, theme);
      e.label = { x: Math.round((sx + ex) / 2 - size.width / 2), y: Math.round(y - BAR_H / 2 - size.height + 2), ...size };
    }
    edges.push(e);
  });

  return { recipe: "sequence", nodes: cards, groups: [], edges, decorations, drawOrder: cards.map((c) => c.id) };
}
