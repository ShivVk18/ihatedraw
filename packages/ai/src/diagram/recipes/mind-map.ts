/**
 * Mind map recipe: the centre topic in the middle, main branches split left
 * and right (balanced by size), each side laid out as a horizontal tree.
 * Straight links run only through the empty gap between columns, so they
 * never cross a card.
 */
import type { CanvasTheme } from "@sketchdoc/core/canvas-theme";
import type { Diagram } from "@sketchdoc/core/diagram";
import { bottom, cy, right } from "../geometry";
import { edgeId, makeCard, type RecipeOutput } from "../layout-common";
import type { LaidOutEdge, LaidOutNode } from "../types";

const COL_GAP = 72;
const SIB_GAP = 14;
const BRANCH_GAP = 28;

export function mindMapRecipe(d: Diagram, theme: CanvasTheme): RecipeOutput {
  const root = d.nodes[0]!; // repair puts the centre first
  const cards = new Map(d.nodes.map((n) => [n.id, makeCard(n, d, n.id === root.id ? { minWidth: 200 } : {}, theme)]));
  const children = new Map<string, string[]>();
  const tree = d.edges.filter((e) => e.style !== "dashed");
  for (const e of tree) children.set(e.from, [...(children.get(e.from) ?? []), e.to]);

  // Subtree heights.
  const height = new Map<string, number>();
  const measure = (id: string, depth: number): number => {
    const kids = children.get(id) ?? [];
    const own = cards.get(id)!.height;
    const kidsH = kids.reduce((s, k) => s + measure(k, depth + 1), 0) + Math.max(0, kids.length - 1) * (depth === 0 ? BRANCH_GAP : SIB_GAP);
    const h = Math.max(own, kidsH);
    height.set(id, h);
    return h;
  };
  measure(root.id, 0);

  // Split branches: greedy balance of subtree heights, keeping model order per side.
  const branches = children.get(root.id) ?? [];
  const sides: { right: string[]; left: string[] } = { right: [], left: [] };
  let rh = 0;
  let lh = 0;
  for (const b of branches) {
    if (rh <= lh) {
      sides.right.push(b);
      rh += height.get(b)! + BRANCH_GAP;
    } else {
      sides.left.push(b);
      lh += height.get(b)! + BRANCH_GAP;
    }
  }

  const rootCard = cards.get(root.id)!;
  rootCard.x = Math.round(-rootCard.width / 2);
  rootCard.y = Math.round(-rootCard.height / 2);

  // Column widths per side and depth.
  const colW = (ids: string[]) => {
    const widths: number[] = [];
    const walk = (id: string, depth: number) => {
      widths[depth] = Math.max(widths[depth] ?? 0, cards.get(id)!.width);
      for (const k of children.get(id) ?? []) walk(k, depth + 1);
    };
    for (const id of ids) walk(id, 0);
    return widths;
  };

  const branchOf = new Map<string, string>();
  const place = (ids: string[], dir: 1 | -1) => {
    const widths = colW(ids);
    const colX: number[] = [];
    let x = rootCard.width / 2 + COL_GAP;
    for (let i = 0; i < widths.length; i++) {
      colX[i] = x;
      x += widths[i]! + COL_GAP;
    }
    const total = ids.reduce((s, id) => s + height.get(id)!, 0) + Math.max(0, ids.length - 1) * BRANCH_GAP;
    let y = -total / 2;
    const put = (id: string, depth: number, top: number, branch: string) => {
      const c = cards.get(id)!;
      branchOf.set(id, branch);
      const h = height.get(id)!;
      const kids = children.get(id) ?? [];
      // Children first, then centre the parent on them.
      let ky = top + (h - (kids.reduce((s, k) => s + height.get(k)!, 0) + Math.max(0, kids.length - 1) * SIB_GAP)) / 2;
      for (const k of kids) {
        put(k, depth + 1, ky, branch);
        ky += height.get(k)! + SIB_GAP;
      }
      const near = colX[depth]!;
      // Right side: left-aligned in the column; left side: right-aligned (mirrored).
      c.x = Math.round(dir === 1 ? near : -near - c.width);
      c.y = Math.round(top + h / 2 - c.height / 2);
    };
    for (const id of ids) {
      put(id, 0, y, id);
      y += height.get(id)! + BRANCH_GAP;
    }
  };
  place(sides.right, 1);
  place(sides.left, -1);

  const nodes: LaidOutNode[] = d.nodes.map((n) => {
    const c = cards.get(n.id)!;
    const branch = branchOf.get(n.id);
    return branch ? { ...c, branch } : c;
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // Links leave from the parent's side facing the child, spread along it.
  const edges: LaidOutEdge[] = [];
  const kidsIndex = new Map<string, number>();
  d.edges.forEach((e, i) => {
    const a = byId.get(e.from)!;
    const b = byId.get(e.to)!;
    const toRight = b.x > a.x;
    const siblings = tree.filter((t) => t.from === e.from && (byId.get(t.to)!.x > a.x) === toRight);
    const k = kidsIndex.get(`${e.from}:${toRight}`) ?? 0;
    kidsIndex.set(`${e.from}:${toRight}`, k + 1);
    const span = a.height - 16;
    const sy = siblings.length > 1 ? a.y + 8 + (span * k) / (siblings.length - 1) : cy(a);
    const start = { x: toRight ? right(a) : a.x, y: Math.round(sy) };
    const end = { x: toRight ? b.x : right(b), y: Math.round(Math.max(b.y + 6, Math.min(bottom(b) - 6, cy(b)))) };
    edges.push({ id: edgeId(i), edge: { ...e }, points: [start, end], orthogonal: false, fromElement: e.from, toElement: e.to });
  });

  const order = [root.id, ...branches.flatMap((b) => d.nodes.filter((n) => branchOf.get(n.id) === b).map((n) => n.id))];
  for (const n of d.nodes) if (!order.includes(n.id)) order.push(n.id);
  return { recipe: "radialTree", nodes, groups: [], edges, decorations: [], drawOrder: order };
}
