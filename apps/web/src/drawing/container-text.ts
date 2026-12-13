/** Text written inside a shape: which shapes take it, how it wraps, and how the shape grows to fit. */
import { measureLineWidth, wrapTextLines } from "@sketchdoc/ai/text-measure";
import type { CanvasElement, CanvasElementType } from "@sketchdoc/core/canvas-types";

const BOX_TYPES: ReadonlySet<CanvasElementType> = new Set<CanvasElementType>([
  "rectangle", "squircle", "pill", "sticky", "ellipse", "diamond", "triangle", "hexagon", "star", "frame",
]);

/** Gap between a shape's edge and the text inside it. */
export const TEXT_INSET = 12;

export const canHoldText = (el: CanvasElement) => BOX_TYPES.has(el.type);

/**
 * True for frames and for boxes drawn around other shapes. A centred label
 * would cover what they hold, so text goes where the user clicked instead.
 */
export function isArea(box: CanvasElement, elements: readonly CanvasElement[]): boolean {
  if (box.type === "frame") return true;
  return elements.some(
    (el) =>
      el.id !== box.id &&
      !el.isDeleted &&
      el.customData?.role !== "decoration" &&
      (el.frameId === box.id || (BOX_TYPES.has(el.type) && contains(box, el) && !(el.width === box.width && el.height === box.height))),
  );
}

export function contains(box: CanvasElement, el: CanvasElement): boolean {
  return el.x >= box.x && el.y >= box.y && el.x + el.width <= box.x + box.width && el.y + el.height <= box.y + box.height;
}

/** Diagram cards measure and break their own lines; only text typed into a shape wraps here. */
export const isWrapped = (el: CanvasElement) => el.type === "text" && Boolean(el.containerId) && el.customData?.wrap === true;

export function wrapLines(text: string, width: number, fontSize: number, fontFamily = 2, fontWeight = 400): string[] {
  return text.split("\n").flatMap((line) => {
    // Keep the line as typed when it fits: wrapping collapses runs of spaces.
    if (!line.trim() || measureLineWidth(line, fontSize, fontFamily, fontWeight) <= width) return [line];
    return wrapTextLines(line, width, fontSize, fontFamily, fontWeight);
  });
}

/** The lines to draw for a text element. Wrapping is never stored, so resizing the shape re-wraps. */
export function textLines(el: CanvasElement): string[] {
  const text = el.text ?? "";
  if (!isWrapped(el)) return text.split("\n");
  const weight = typeof el.customData?.fontWeight === "number" ? el.customData.fontWeight : 400;
  return wrapLines(text, el.width, el.fontSize ?? 16, el.fontFamily ?? 2, weight);
}

/** How much taller the shape must be for its text to stay inside. */
export function missingHeight(text: CanvasElement): number {
  const needed = textLines(text).length * (text.fontSize ?? 16) * (text.lineHeight ?? 1.25);
  return Math.max(0, Math.ceil(needed - text.height));
}
