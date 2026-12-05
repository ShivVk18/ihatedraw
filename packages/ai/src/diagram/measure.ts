/**
 * Card sizes from measured text (§7: at least 160×52, label 18 px, note 13 px,
 * mono role tag 11 px above the label).
 */
import type { CanvasTheme } from "@sketchdoc/core/canvas-theme";
import { DEFAULT_CANVAS_THEME } from "@sketchdoc/core/canvas-theme";
import { measureLineWidth, wrapTextLines } from "../text-measure";
import type { Box, CardText } from "./types";

export const CARD = {
  minWidth: 160,
  maxWidth: 280,
  minHeight: 52,
  padX: 20,
  padTop: 12,
  padBottom: 12,
  tagLine: 14,
  gap: 4,
  labelLine: 23,
  noteLine: 17,
  fieldLine: 19,
  maxLabelLines: 2,
  maxNoteLines: 2,
} as const;

export interface CardContent {
  tag: string;
  label: string;
  note?: string;
  fields?: string[];
}

export interface MeasuredCard {
  width: number;
  height: number;
  text: CardText;
}

export function measureCard(c: CardContent, opts: { minWidth?: number; maxWidth?: number } = {}, theme: CanvasTheme = DEFAULT_CANVAS_THEME): MeasuredCard {
  const F = theme.font;
  const minW = opts.minWidth ?? CARD.minWidth;
  const maxW = opts.maxWidth ?? CARD.maxWidth;
  const maxText = maxW - CARD.padX * 2;

  const labelOneLine = measureLineWidth(c.label, F.labelSize, F.sans, 600);
  const labelLines =
    labelOneLine <= maxText ? [c.label] : wrapTextLines(c.label, maxText, F.labelSize, F.sans, 600).slice(0, CARD.maxLabelLines);
  const noteLines = c.note ? wrapTextLines(c.note, maxText, F.noteSize, F.sans, 400).slice(0, CARD.maxNoteLines) : [];
  const fieldLines = (c.fields ?? []).map((f) => f);

  const widths = [
    ...labelLines.map((l) => measureLineWidth(l, F.labelSize, F.sans, 600)),
    ...noteLines.map((l) => measureLineWidth(l, F.noteSize, F.sans, 400)),
    ...fieldLines.map((l) => measureLineWidth(l, F.noteSize, F.mono, 400)),
    measureLineWidth(c.tag.toUpperCase(), F.roleSize, F.mono, 500),
  ];
  const width = Math.round(Math.min(maxW, Math.max(minW, Math.max(...widths) + CARD.padX * 2)));
  let height = CARD.padTop + CARD.tagLine + CARD.gap + labelLines.length * CARD.labelLine;
  if (noteLines.length) height += CARD.gap + noteLines.length * CARD.noteLine;
  if (fieldLines.length) height += CARD.gap * 3 + fieldLines.length * CARD.fieldLine;
  height += CARD.padBottom;
  return {
    width,
    height: Math.round(Math.max(CARD.minHeight, height)),
    text: { tag: c.tag, labelLines, noteLines, fieldLines },
  };
}

/** Size of an edge label chip. */
export function measureEdgeLabel(text: string, theme: CanvasTheme = DEFAULT_CANVAS_THEME): { width: number; height: number } {
  return {
    width: Math.ceil(measureLineWidth(text, theme.font.edgeLabelSize, theme.font.sans, 500)) + 14,
    height: Math.ceil(theme.font.edgeLabelSize * 1.25) + 8,
  };
}

/** Box for a single line of text at a given size, top-left at (x, y). */
export function textBox(text: string, x: number, y: number, size: number, weight = 600, family: number = 2): Box {
  return { x, y, width: Math.ceil(measureLineWidth(text, size, family, weight)) + 4, height: Math.ceil(size * 1.3) };
}
