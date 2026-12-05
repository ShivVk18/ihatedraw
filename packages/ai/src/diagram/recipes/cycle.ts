/**
 * Cycle recipe (§7): steps on a circle, clockwise from the top, the cycle's
 * name in the centre. Inputs, outputs and enzymes sit outside their step on
 * the same ray, linked by short straight arrows.
 */
import type { CanvasTheme } from "@sketchdoc/core/canvas-theme";
import type { Diagram } from "@sketchdoc/core/diagram";
import { overlaps, straightEdge } from "../geometry";
import { edgeId, makeCard, placeEdgeLabels, type RecipeOutput } from "../layout-common";
import { measureLineWidth, wrapTextLines } from "../../text-measure";
import type { Box, LaidOutDecoration, LaidOutEdge, LaidOutNode } from "../types";

const RING_GAP = 40;
const SAT_GAP = 36;

export function cycleRecipe(d: Diagram, theme: CanvasTheme): RecipeOutput {
  const ringNodes = d.nodes.filter((n) => n.role === "step");
  const ring = ringNodes.map((n, i) => makeCard(n, d, { tag: `step ${i + 1}` }, theme));
  const ringIds = new Set(ring.map((r) => r.id));
  const n = ring.length;

  // Title in the centre, wrapped to at most 3 lines.
  const titleSize = theme.font.titleSize;
  const titleLines = wrapTextLines(d.title, 220, titleSize, theme.font.sans, 700).slice(0, 3);
  const titleW = Math.max(...titleLines.map((l) => measureLineWidth(l, titleSize, theme.font.sans, 700))) + 8;
  const titleH = titleLines.length * Math.round(titleSize * 1.25);

  const halfDiag = Math.max(...ring.map((c) => Math.hypot(c.width, c.height) / 2));
  // Neighbours must not touch; the title must clear every chord.
  const rChord = (2 * halfDiag + RING_GAP) / (2 * Math.sin(Math.PI / n));
  const rTitle = (Math.hypot(titleW, titleH) / 2 + 24) / Math.cos(Math.PI / n) + halfDiag * 0.6;
  const R = Math.round(Math.max(rChord, rTitle, 200));

  const angleOf = new Map<string, number>();
  ring.forEach((c, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    angleOf.set(c.id, a);
    c.x = Math.round(R * Math.cos(a) - c.width / 2);
    c.y = Math.round(R * Math.sin(a) - c.height / 2);
  });

  // Satellites: one ray per satellite, fanned around its step's angle.
  const sats: LaidOutNode[] = [];
  const satsOf = new Map<string, string[]>();
  for (const e of d.edges) {
    const satId = ringIds.has(e.from) ? (ringIds.has(e.to) ? null : e.to) : e.from;
    if (!satId) continue;
    const stepId = satId === e.from ? e.to : e.from;
    satsOf.set(stepId, [...(satsOf.get(stepId) ?? []), satId]);
  }
  const placed: Box[] = [...ring];
  for (const step of ring) {
    const ids = satsOf.get(step.id) ?? [];
    ids.forEach((id, k) => {
      const node = d.nodes.find((x) => x.id === id)!;
      const card = makeCard(node, d, {}, theme);
      const base = angleOf.get(step.id)!;
      const spread = 0.32;
      const angle = base + (k - (ids.length - 1) / 2) * spread;
      let r = R + halfDiag + SAT_GAP + Math.hypot(card.width, card.height) / 2;
      for (let tries = 0; tries < 40; tries++) {
        card.x = Math.round(r * Math.cos(angle) - card.width / 2);
        card.y = Math.round(r * Math.sin(angle) - card.height / 2);
        const [p, q] = straightEdge(card, step);
        const clear = !placed.some((b) => overlaps(card, b, 16)) && !placed.some((b) => b !== step && segmentTouches(p!, q!, b));
        if (clear) break;
        r += 24;
      }
      placed.push(card);
      sats.push(card);
    });
  }

  const nodes = [...ring, ...sats];
  const byId = new Map(nodes.map((c) => [c.id, c]));
  const edges: LaidOutEdge[] = [];
  d.edges.forEach((e, i) => {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (!a || !b) return;
    edges.push({ id: edgeId(i), edge: { ...e }, points: straightEdge(a, b), orthogonal: false, fromElement: e.from, toElement: e.to });
  });

  const lineH = Math.round(titleSize * 1.25);
  const decorations: LaidOutDecoration[] = titleLines.map((line, i) => {
    const w = measureLineWidth(line, titleSize, theme.font.sans, 700) + 8;
    return {
      id: `title-${i}`,
      kind: "text",
      box: { x: Math.round(-w / 2), y: Math.round(-titleH / 2 + i * lineH), width: Math.round(w), height: lineH },
      text: line,
      fontSize: titleSize,
      solid: true,
    };
  });

  placeEdgeLabels(edges, [...nodes, ...decorations.map((x) => x.box)], theme);
  return {
    recipe: "cycle",
    nodes,
    groups: [],
    edges,
    decorations,
    drawOrder: [...ring.map((c) => c.id), ...sats.map((c) => c.id)],
    titleDrawn: true,
  };
}

function segmentTouches(a: { x: number; y: number }, b: { x: number; y: number }, box: Box): boolean {
  const steps = 24;
  for (let i = 1; i < steps; i++) {
    const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
    if (p.x > box.x - 6 && p.x < box.x + box.width + 6 && p.y > box.y - 6 && p.y < box.y + box.height + 6) return true;
  }
  return false;
}
