/**
 * Labelled diagram recipe (Wave 1, ADR-018): a placeholder frame where the
 * image will go, numbered pins inside it, and a legend column of part cards
 * on each side joined to their pins by leader lines. No vision yet.
 */
import type { CanvasTheme } from "@sketchdoc/core/canvas-theme";
import type { Diagram } from "@sketchdoc/core/diagram";
import { cy, right } from "../geometry";
import { makeCard, type RecipeOutput } from "../layout-common";
import { textBox } from "../measure";
import type { LaidOutDecoration, LaidOutNode } from "../types";

const FRAME_W = 380;
const FRAME_H = 300;
const SIDE_GAP = 72;
const STACK_GAP = 16;
const PIN = 22;

export function labelledRecipe(d: Diagram, theme: CanvasTheme): RecipeOutput {
  const parts = [...d.nodes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const cards = parts.map((n, i) => ({ ...makeCard(n, d, { tag: `${i + 1} · ${n.role === "question" ? "question" : "part"}` }, theme), pin: i + 1 }));
  const half = Math.ceil(cards.length / 2);
  const left = cards.slice(0, half);
  const rightCol = cards.slice(half);
  const colH = (list: LaidOutNode[]) => list.reduce((s, c) => s + c.height, 0) + Math.max(0, list.length - 1) * STACK_GAP;
  const frameH = Math.max(FRAME_H, colH(left), colH(rightCol));
  const leftW = Math.max(0, ...left.map((c) => c.width));
  const frame = { x: leftW + SIDE_GAP, y: 0, width: FRAME_W, height: frameH };

  const decorations: LaidOutDecoration[] = [
    { id: "frame", kind: "frame", box: frame, dashed: true },
  ];
  const nodes: LaidOutNode[] = [];
  const stack = (list: LaidOutNode[], side: "left" | "right") => {
    let y = (frameH - colH(list)) / 2;
    list.forEach((c, k) => {
      c.x = side === "left" ? leftW - c.width : right(frame) + SIDE_GAP;
      c.y = Math.round(y);
      y += c.height + STACK_GAP;
      nodes.push(c);
      // Pin inside the frame, on the card's side, at the card's height.
      const px = side === "left" ? frame.x + 40 + (k % 2) * 60 : right(frame) - 40 - PIN - (k % 2) * 60;
      const py = Math.round(Math.max(frame.y + 12, Math.min(frame.y + frame.height - PIN - 12, cy(c) - PIN / 2)));
      decorations.push({ id: `pin-${c.id}`, kind: "pin", box: { x: px, y: py, width: PIN, height: PIN }, text: String(c.pin), tone: "accent", solid: true });
      const from = { x: side === "left" ? right(c) : c.x, y: Math.round(cy(c)) };
      const to = { x: side === "left" ? px : px + PIN, y: py + PIN / 2 };
      decorations.push({ id: `leader-${c.id}`, kind: "line", box: { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) }, points: [from, to] });
    });
  };
  stack(left, "left");
  stack(rightCol, "right");
  const hint = textBox("Add an image here", 0, 0, theme.font.noteSize, 500);
  decorations.push({
    id: "frame-hint",
    kind: "text",
    box: { ...hint, x: Math.round(frame.x + (frame.width - hint.width) / 2), y: Math.round(frame.y + frame.height / 2 - hint.height / 2) },
    text: "Add an image here",
    fontSize: theme.font.noteSize,
  });
  return { recipe: "labelled", nodes, groups: [], edges: [], decorations, drawOrder: cards.map((c) => c.id) };
}
