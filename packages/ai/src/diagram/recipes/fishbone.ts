/**
 * Cause-and-effect (fishbone) recipe: a spine runs right into the effect;
 * each category is a slanted bone, alternating above and below the spine,
 * with its causes stacked to the left of the bone on short ribs.
 */
import type { CanvasTheme } from "@sketchdoc/core/canvas-theme";
import type { Diagram } from "@sketchdoc/core/diagram";
import { cy, right } from "../geometry";
import { makeCard, type RecipeOutput } from "../layout-common";
import { textBox } from "../measure";
import type { LaidOutDecoration, LaidOutGroup, LaidOutNode } from "../types";

const SLANT = 0.45; // horizontal run per unit of rise
const RIB = 16;
const STACK_GAP = 14;
const NEAR_SPINE = 36;
const LABEL_SPACE = 34;
const SLOT_GAP = 48;

export function fishboneRecipe(d: Diagram, theme: CanvasTheme): RecipeOutput {
  const effectNode = d.nodes.find((n) => n.role === "effect")!;
  const effect = makeCard(effectNode, d, { minWidth: 200 }, theme);
  const cards = new Map(d.nodes.filter((n) => n !== effectNode).map((n) => [n.id, makeCard(n, d, {}, theme)]));
  const cats = d.groups.filter((g) => d.nodes.some((n) => n.group === g.id));

  const causesOf = (gid: string) => d.nodes.filter((n) => n.group === gid && n !== effectNode).map((n) => cards.get(n.id)!);
  const boneH = (gid: string) => NEAR_SPINE + causesOf(gid).reduce((s, c) => s + c.height + STACK_GAP, 0) + LABEL_SPACE;
  const H = Math.max(160, ...cats.map((g) => boneH(g.id)));
  const maxW = Math.max(160, ...[...cards.values()].map((c) => c.width));
  const slotW = H * SLANT + maxW + RIB + SLOT_GAP;

  effect.x = 0;
  effect.y = Math.round(-effect.height / 2);
  const spineEnd = effect.x;
  const slots = Math.ceil(cats.length / 2);
  const firstBoneX = spineEnd - 60;

  const nodes: LaidOutNode[] = [effect];
  const groups: LaidOutGroup[] = [];
  const decorations: LaidOutDecoration[] = [];
  cats.forEach((g, i) => {
    const slot = Math.floor(i / 2);
    const up = i % 2 === 0;
    const sign = up ? -1 : 1;
    const bx = Math.round(firstBoneX - slot * slotW);
    const boneAt = (y: number) => bx - Math.abs(y) * SLANT; // x of the bone at height y
    const tipY = sign * H;
    const tip = { x: Math.round(boneAt(tipY)), y: tipY };
    decorations.push({
      id: `bone-${g.id}`,
      kind: "line",
      box: { x: tip.x, y: Math.min(0, tipY), width: bx - tip.x, height: H },
      points: [tip, { x: bx, y: 0 }],
      arrowhead: true,
    });
    // Category name just beyond the bone's tip.
    const lb = textBox(g.label, 0, 0, theme.font.groupSize + 1, 700);
    const labelBox = { ...lb, x: Math.round(tip.x - lb.width / 2), y: up ? tipY - lb.height - 6 : tipY + 6 };
    decorations.push({ id: `cat-${g.id}`, kind: "chip", box: labelBox, text: g.label, solid: true });
    groups.push({ id: g.id, group: g, ...labelBox, container: false, labelBox });

    let dist = NEAR_SPINE;
    for (const c of causesOf(g.id)) {
      const yMid = sign * (dist + c.height / 2);
      const ribEnd = boneAt(yMid);
      c.x = Math.round(ribEnd - RIB - c.width);
      c.y = Math.round(yMid - c.height / 2);
      dist += c.height + STACK_GAP;
      nodes.push(c);
      decorations.push({
        id: `rib-${c.id}`,
        kind: "line",
        box: { x: right(c), y: Math.round(cy(c)), width: RIB, height: 0 },
        points: [
          { x: right(c), y: Math.round(cy(c)) },
          { x: Math.round(ribEnd), y: Math.round(cy(c)) },
        ],
      });
    }
  });
  const spineStart = Math.min(firstBoneX - (slots - 1) * slotW - H * SLANT - 20, ...nodes.map((n) => n.x));
  decorations.unshift({
    id: "spine",
    kind: "line",
    box: { x: spineStart, y: 0, width: spineEnd - spineStart, height: 0 },
    points: [
      { x: spineStart, y: 0 },
      { x: spineEnd, y: 0 },
    ],
    arrowhead: true,
  });
  return {
    recipe: "fishbone",
    nodes,
    groups,
    edges: [],
    decorations,
    drawOrder: [effect.id, ...cats.flatMap((g) => causesOf(g.id).map((c) => c.id))],
  };
}
