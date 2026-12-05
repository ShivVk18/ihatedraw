/**
 * Timeline recipe (§7): a horizontal axis; cards alternate above and below
 * it on stems. Positions follow the dates to scale when every date parses,
 * otherwise they are evenly spaced. Groups (days, periods) become bands.
 */
import type { CanvasTheme } from "@sketchdoc/core/canvas-theme";
import type { Diagram } from "@sketchdoc/core/diagram";
import { bottom, overlaps, right, unionBox } from "../geometry";
import { GROUP_PAD, groupLabelBox, makeCard, type RecipeOutput } from "../layout-common";
import type { LaidOutDecoration, LaidOutGroup, LaidOutNode } from "../types";

const STEM = 44;
const LEVEL_GAP = 20;
const MIN_STEP = 120;
const GROUP_SPACE = 48;

/** A sortable number for a date-ish string, or null. */
export function parseWhen(raw: string | undefined): number | null {
  if (!raw) return null;
  const s = raw.trim();
  const day = s.match(/^(?:day|दिन)\s*(\d{1,3})\b/i);
  if (day) return Number(day[1]);
  const bce = s.match(/^(\d{1,5})\s*(BC|BCE|ईसा पूर्व)$/i);
  if (bce) return -Number(bce[1]);
  const year = s.match(/^(\d{3,4})(?:\s*(?:AD|CE))?$/i);
  if (year) return Number(year[1]);
  if (/^\d{4}-\d{2}(-\d{2})?/.test(s) || /\b\d{4}\b/.test(s)) {
    const t = Date.parse(s);
    if (Number.isFinite(t)) return t / 86_400_000 / 365.25 + 1970;
  }
  return null;
}

export function timelineRecipe(d: Diagram, theme: CanvasTheme): RecipeOutput {
  const groupIndex = new Map(d.groups.map((g, i) => [g.id, i]));
  // Order: by group (bands must be contiguous), then by order.
  const ordered = [...d.nodes].sort(
    (a, b) => (groupIndex.get(a.group ?? "") ?? 99) - (groupIndex.get(b.group ?? "") ?? 99) || (a.order ?? 0) - (b.order ?? 0),
  );
  const cards = ordered.map((n) => makeCard(n, d, { tag: n.date ?? (n.role === "event" ? "event" : n.role) }, theme));
  const whens = ordered.map((n) => parseWhen(n.date));
  const toScale = !d.groups.length && whens.every((w) => w !== null) && new Set(whens).size === whens.length && whens.length >= 3;

  const maxW = Math.max(...cards.map((c) => c.width));
  const step = Math.max(MIN_STEP, Math.round((maxW + 32) / 2));
  const xs: number[] = [];
  if (toScale) {
    const lo = whens[0]!;
    const span = Math.max(1e-9, whens[whens.length - 1]! - lo);
    const width = step * (cards.length - 1) * 1.4;
    cards.forEach((_, i) => xs.push(((whens[i]! - lo) / span) * width));
  } else cards.forEach((_, i) => xs.push(i * step));

  // Enforce spacing: neighbours on opposite sides need `step`, same side needs no overlap.
  const sideOf = (i: number) => (i % 2 === 0 ? -1 : 1);
  for (let i = 1; i < cards.length; i++) {
    let x = Math.max(xs[i]!, xs[i - 1]! + Math.min(step, 70));
    if (i >= 2) x = Math.max(x, xs[i - 2]! + (cards[i - 2]!.width + cards[i]!.width) / 2 + 24);
    const gPrev = ordered[i - 1]!.group;
    if (d.groups.length && ordered[i]!.group !== gPrev) {
      // New band: clear everything of the previous band.
      const prevRight = Math.max(...cards.slice(0, i).map((c, j) => xs[j]! + c.width / 2));
      x = Math.max(x, prevRight + GROUP_PAD.right + GROUP_SPACE + GROUP_PAD.left + cards[i]!.width / 2);
    }
    xs[i] = x;
  }

  // Stack cards on their side, bumping a level outwards when they would touch.
  const nodes: LaidOutNode[] = [];
  const decorations: LaidOutDecoration[] = [];
  cards.forEach((c, i) => {
    const side = sideOf(i);
    c.x = Math.round(xs[i]! - c.width / 2);
    let level = 0;
    for (;;) {
      const off = STEM + level * (LEVEL_GAP + 80);
      c.y = Math.round(side < 0 ? -off - c.height : off);
      if (!nodes.some((o) => overlaps(o, c, 12))) break;
      level += 1;
    }
    nodes.push(c);
    const x = Math.round(xs[i]!);
    decorations.push({
      id: `stem-${c.id}`,
      kind: "line",
      box: { x, y: Math.min(0, c.y), width: 0, height: Math.abs(side < 0 ? bottom(c) : c.y) },
      points: [
        { x, y: 0 },
        { x, y: side < 0 ? bottom(c) : c.y },
      ],
    });
    decorations.push({ id: `dot-${c.id}`, kind: "pin", box: { x: x - 5, y: -5, width: 10, height: 10 }, tone: "accent" });
  });

  const xMin = Math.min(...nodes.map((n) => n.x)) - 24;
  const xMax = Math.max(...nodes.map(right)) + 40;
  decorations.unshift({
    id: "axis",
    kind: "line",
    box: { x: xMin, y: 0, width: xMax - xMin, height: 0 },
    points: [
      { x: xMin, y: 0 },
      { x: xMax, y: 0 },
    ],
    arrowhead: true,
  });

  const groups: LaidOutGroup[] = d.groups
    .map((g) => {
      const members = nodes.filter((n) => n.node.group === g.id);
      if (!members.length) return null;
      const u = unionBox(members);
      const b = {
        x: u.x - GROUP_PAD.left,
        y: Math.min(u.y, 0) - GROUP_PAD.top,
        width: u.width + GROUP_PAD.left + GROUP_PAD.right,
        height: Math.max(bottom(u), 0) - Math.min(u.y, 0) + GROUP_PAD.top + GROUP_PAD.bottom,
      };
      return { id: g.id, group: g, ...b, container: true, labelBox: groupLabelBox(b) };
    })
    .filter((g): g is LaidOutGroup => g !== null);
  // Bands share the same top and bottom so they read as one strip.
  if (groups.length) {
    const top = Math.min(...groups.map((g) => g.y));
    const bot = Math.max(...groups.map(bottom));
    for (const g of groups) {
      g.y = top;
      g.height = bot - top;
      g.labelBox = groupLabelBox(g);
    }
  }
  return { recipe: "timeline", nodes, groups, edges: [], decorations, drawOrder: nodes.map((n) => n.id) };
}
