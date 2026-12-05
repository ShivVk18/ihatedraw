import type { CanvasTheme } from "@sketchdoc/core/canvas-theme";
import { DEFAULT_CANVAS_THEME } from "@sketchdoc/core/canvas-theme";
import type { Diagram, DiagramNode } from "@sketchdoc/core/diagram";
import { distToSegment, overlaps, segmentsOf } from "./geometry";
import { measureCard, measureEdgeLabel } from "./measure";
import { shapeForRole, tagForRole } from "./styles";
import type { Box, LaidOutDecoration, LaidOutEdge, LaidOutGroup, LaidOutNode, LayoutRecipeId, Point } from "./types";

export const GROUP_PAD = { top: 44, left: 24, bottom: 24, right: 24 } as const;
export const GAP = 40;

/** What a recipe returns; layout.ts adds the diagram, bounds, title and caveat. */
export interface RecipeOutput {
  recipe: LayoutRecipeId;
  nodes: LaidOutNode[];
  groups: LaidOutGroup[];
  edges: LaidOutEdge[];
  decorations: LaidOutDecoration[];
  drawOrder: string[];
  /** The recipe draws the title itself (cycle centre). */
  titleDrawn?: boolean;
}

export type Recipe = (diagram: Diagram, theme: CanvasTheme) => Promise<RecipeOutput> | RecipeOutput;

/** A card at (0,0) sized from its text. Recipes move it. */
export function makeCard(
  n: DiagramNode,
  diagram: Diagram,
  opts: { tag?: string; minWidth?: number; maxWidth?: number } = {},
  theme: CanvasTheme = DEFAULT_CANVAS_THEME,
): LaidOutNode {
  const m = measureCard(
    {
      tag: opts.tag ?? tagForRole(n.role, diagram.kind),
      label: n.label,
      ...(n.note ? { note: n.note } : {}),
      ...(n.fields ? { fields: n.fields } : {}),
    },
    { ...(opts.minWidth ? { minWidth: opts.minWidth } : {}), ...(opts.maxWidth ? { maxWidth: opts.maxWidth } : {}) },
    theme,
  );
  return { id: n.id, node: n, x: 0, y: 0, width: m.width, height: m.height, shape: shapeForRole(n.role), text: m.text };
}

export function groupLabelBox(g: Box): Box {
  return { x: g.x + 14, y: g.y + 10, width: Math.max(40, Math.min(g.width - 28, 260)), height: 24 };
}

export function edgeId(i: number): string {
  return `e${i}`;
}

/**
 * Places each edge label as a chip on its own route: the spot that hits no
 * card, solid decoration or other label, prefers the middle of long segments
 * and covers as little of other connectors as possible.
 */
export function placeEdgeLabels(edges: LaidOutEdge[], blocked: Box[], theme: CanvasTheme): void {
  const taken = [...blocked];
  for (const e of edges) {
    if (!e.edge.label) continue;
    const size = measureEdgeLabel(e.edge.label, theme);
    const others = edges.filter((o) => o !== e).flatMap(segmentsOf);
    const own = segmentsOf(e);
    let best: { box: Box; score: number } | null = null;
    own.forEach(([a, b], si) => {
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1) return;
      const horizontal = Math.abs(b.y - a.y) < 1;
      const nx = -(b.y - a.y) / len;
      const ny = (b.x - a.x) / len;
      const side = horizontal ? size.height / 2 + 4 : size.width / 2 + 6;
      const offsets = [
        { d: 0, penalty: 0 },
        { d: side, penalty: 12 },
        { d: -side, penalty: 14 },
      ];
      for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) {
        for (const off of offsets) {
          const p = { x: a.x + (b.x - a.x) * t + nx * off.d, y: a.y + (b.y - a.y) * t + ny * off.d };
          const box = { x: Math.round(p.x - size.width / 2), y: Math.round(p.y - size.height / 2), ...size };
          if (taken.some((n) => overlaps(box, n, 4))) continue;
          const fits = len >= (horizontal ? size.width : size.height) + 8;
          const crossing = others.filter(([c, d]) => segmentNearBox(c, d, box)).length;
          const score =
            (horizontal ? 0 : 30) + (fits ? 0 : 60) + off.penalty + crossing * 25 + Math.abs(t - 0.5) * 30 + Math.abs(si - (own.length - 1) / 2) * 6;
          if (!best || score < best.score) best = { box, score };
        }
      }
    });
    if (!best) {
      // Nothing free on the route: drop the label rather than cover a card.
      delete e.edge.label;
      continue;
    }
    e.label = (best as { box: Box }).box;
    taken.push(e.label);
  }
}

function segmentNearBox(a: Point, b: Point, box: Box): boolean {
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  return distToSegment(c, a, b) < Math.max(box.width, box.height) / 2;
}

/**
 * Spreads arrow endpoints that land on the same point of the same card along
 * that side, so connectors never merge (§7). Works on orthogonal routes: the
 * neighbouring bend moves with the endpoint.
 */
export function separateEndpoints(edges: LaidOutEdge[], boxes: Map<string, Box>, step = 12): void {
  const byKey = new Map<string, Array<{ e: LaidOutEdge; end: "start" | "end" }>>();
  for (const e of edges) {
    for (const end of ["start", "end"] as const) {
      const p = end === "start" ? e.points[0]! : e.points[e.points.length - 1]!;
      const owner = end === "start" ? e.fromElement : e.toElement;
      const key = `${owner}@${Math.round(p.x)},${Math.round(p.y)}`;
      const list = byKey.get(key) ?? [];
      list.push({ e, end });
      byKey.set(key, list);
    }
  }
  for (const [key, list] of byKey) {
    if (list.length < 2) continue;
    const box = boxes.get(key.split("@")[0]!);
    if (!box) continue;
    list.forEach(({ e, end }, i) => {
      if (i === 0) return;
      const shift = Math.ceil(i / 2) * step * (i % 2 ? 1 : -1);
      const pts = e.points;
      const idx = end === "start" ? 0 : pts.length - 1;
      const nb = end === "start" ? 1 : pts.length - 2;
      const p = pts[idx]!;
      const onVertical = Math.abs(p.x - box.x) < 1 || Math.abs(p.x - (box.x + box.width)) < 1;
      if (onVertical) {
        const y = Math.max(box.y + 6, Math.min(box.y + box.height - 6, p.y + shift));
        if (pts[nb] && Math.abs(pts[nb]!.y - p.y) < 1 && pts.length > 2) pts[nb] = { ...pts[nb]!, y };
        else if (pts.length === 2) {
          // Straight segment: add a jog so it stays orthogonal.
          const q = pts[nb]!;
          const midX = Math.round((p.x + q.x) / 2);
          const jog = end === "start" ? [{ x: p.x, y }, { x: midX, y }, { x: midX, y: q.y }] : [{ x: midX, y: q.y }, { x: midX, y }, { x: p.x, y }];
          if (end === "start") e.points = [jog[0]!, jog[1]!, jog[2]!, q];
          else e.points = [q, jog[0]!, jog[1]!, jog[2]!];
          return;
        }
        pts[idx] = { x: p.x, y };
      } else {
        const x = Math.max(box.x + 6, Math.min(box.x + box.width - 6, p.x + shift));
        if (pts[nb] && Math.abs(pts[nb]!.x - p.x) < 1 && pts.length > 2) pts[nb] = { ...pts[nb]!, x };
        else if (pts.length === 2) {
          const q = pts[nb]!;
          const midY = Math.round((p.y + q.y) / 2);
          const jog = end === "start" ? [{ x, y: p.y }, { x, y: midY }, { x: q.x, y: midY }] : [{ x: q.x, y: midY }, { x, y: midY }, { x, y: p.y }];
          if (end === "start") e.points = [jog[0]!, jog[1]!, jog[2]!, q];
          else e.points = [q, jog[0]!, jog[1]!, jog[2]!];
          return;
        }
        pts[idx] = { x, y: p.y };
      }
    });
  }
}
