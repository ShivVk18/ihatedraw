import type { AINode } from "./schema";

export interface TextMeasureOptions {
  fontFamily?: number;
  titleFontSize?: number;
  titleFontWeight?: number;
  descriptionFontSize?: number;
  lineHeight?: number;
  maxContentWidth?: number;
  paddingX?: number;
  paddingY?: number;
  hasIcon?: boolean;
}

export interface MeasuredNodeGeometry {
  width: number;
  height: number;
  titleLines: string[];
  descriptionLines: string[];
  titleBlockWidth: number;
  titleBlockHeight: number;
  descriptionBlockWidth: number;
  descriptionBlockHeight: number;
  paddingX: number;
  paddingY: number;
  fontFamily: number;
  titleFontSize: number;
  descriptionFontSize: number;
  lineHeight: number;
}

export interface MeasuredLabelSize {
  width: number;
  height: number;
  lines: string[];
}

const MAX_CACHE_SIZE = 1000;
const measureCache = new Map<string, MeasuredNodeGeometry>();
const labelCache = new Map<string, MeasuredLabelSize>();

let cachedCanvasCtx: CanvasRenderingContext2D | null | undefined;
function getCanvasCtx(): CanvasRenderingContext2D | null {
  if (cachedCanvasCtx !== undefined) return cachedCanvasCtx;
  if (typeof document === "undefined") {
    cachedCanvasCtx = null;
    return null;
  }
  try {
    const canvas = document.createElement("canvas");
    cachedCanvasCtx = canvas.getContext("2d");
  } catch {
    cachedCanvasCtx = null;
  }
  return cachedCanvasCtx;
}

/** Resolves a next/font CSS variable (hashed family names) when running in the app. */
function cssFontVar(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v ? `${v}, ${fallback}` : fallback;
}

function fontFamilyCss(fontFamily: number): string {
  switch (fontFamily) {
    // Family 1 (formerly Kalam) renders as Inter Tight since ADR-017.
    case 3:
      return cssFontVar("--font-jetbrains-mono", "ui-monospace, monospace");
    default:
      return cssFontVar("--font-inter-tight", "system-ui, sans-serif");
  }
}

/**
 * Measures single-line text width in pixels using Canvas 2D when available,
 * or a deterministic calibrated glyph-width model in headless Node/tests.
 */
export function measureLineWidth(
  text: string,
  fontSize: number,
  fontFamily = 2,
  fontWeight = 500,
): number {
  if (!text) return 0;
  const ctx = getCanvasCtx();
  if (ctx) {
    ctx.font = `${fontWeight} ${fontSize}px ${fontFamilyCss(fontFamily)}`;
    return Math.ceil(ctx.measureText(text).width);
  }

  // Deterministic fallback calibrated to Helvetica / generic sans metrics
  const familyScale = fontFamily === 3 ? 0.62 : 0.56;
  const weightScale = fontWeight >= 600 ? 1.05 : 1.0;
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    // Combining marks (Devanagari matras, accents) add no width of their own.
    if (/\p{M}/u.test(ch)) continue;
    if (ch === " ") width += fontSize * 0.28;
    else if (/[\u0900-\u0DFF]/.test(ch)) width += fontSize * 0.66;
    else if ("ilIjtf1|!.,:;".includes(ch)) width += fontSize * 0.3;
    else if ("mwMW@#%&".includes(ch)) width += fontSize * 0.84;
    else if (ch >= "A" && ch <= "Z") width += fontSize * (familyScale + 0.12);
    else width += fontSize * familyScale;
  }
  return Math.ceil(width * weightScale);
}

/**
 * Word-wraps text into lines that fit within `maxWidth` pixels.
 * Hard-breaks single overly long tokens so no line ever exceeds `maxWidth`.
 */
export function wrapTextLines(
  text: string,
  maxWidth: number,
  fontSize: number,
  fontFamily = 2,
  fontWeight = 500,
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureLineWidth(candidate, fontSize, fontFamily, fontWeight) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (measureLineWidth(word, fontSize, fontFamily, fontWeight) <= maxWidth) {
          current = word;
        } else {
          // Break long token character by character
          let chunk = "";
          for (const ch of word) {
            if (
              chunk &&
              measureLineWidth(chunk + ch, fontSize, fontFamily, fontWeight) > maxWidth
            ) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [text.trim() || "Node"];
}

function setBounded<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.size >= MAX_CACHE_SIZE) {
    const first = map.keys().next().value;
    if (first !== undefined) map.delete(first);
  }
  map.set(key, value);
}

export function measureNodeGeometry(
  node: Pick<AINode, "label" | "description" | "shape">,
  opts: TextMeasureOptions = {},
): MeasuredNodeGeometry {
  const fontFamily = opts.fontFamily ?? 2;
  const titleFontSize = opts.titleFontSize ?? (node.shape === "text" ? 17 : 15);
  const titleFontWeight = opts.titleFontWeight ?? 600;
  const descriptionFontSize = opts.descriptionFontSize ?? 12;
  const lineHeight = opts.lineHeight ?? 1.28;
  const maxContentWidth = opts.maxContentWidth ?? (node.shape === "diamond" ? 160 : 210);
  const paddingX = opts.paddingX ?? (node.shape === "text" ? 8 : 22);
  const paddingY = opts.paddingY ?? (node.shape === "text" ? 6 : 16);
  const iconGutter = opts.hasIcon ? 20 : 0;

  const cacheKey = JSON.stringify([
    node.label,
    node.description ?? "",
    node.shape,
    fontFamily,
    titleFontSize,
    titleFontWeight,
    descriptionFontSize,
    lineHeight,
    maxContentWidth,
    paddingX,
    paddingY,
    iconGutter,
  ]);
  const cached = measureCache.get(cacheKey);
  if (cached) return cached;

  const titleLines = wrapTextLines(
    node.label,
    maxContentWidth,
    titleFontSize,
    fontFamily,
    titleFontWeight,
  );
  const titleLineH = Math.ceil(titleFontSize * lineHeight);
  const titleBlockHeight = titleLines.length * titleLineH;
  const titleBlockWidth = Math.max(
    ...titleLines.map((l) => measureLineWidth(l, titleFontSize, fontFamily, titleFontWeight)),
    24,
  );

  const desc = node.description?.trim() ?? "";
  const descriptionLines = desc
    ? wrapTextLines(desc, maxContentWidth, descriptionFontSize, fontFamily, 400)
    : [];
  const descLineH = Math.ceil(descriptionFontSize * lineHeight);
  const descriptionBlockHeight = descriptionLines.length * descLineH;
  const descriptionBlockWidth =
    descriptionLines.length > 0
      ? Math.max(
          ...descriptionLines.map((l) =>
            measureLineWidth(l, descriptionFontSize, fontFamily, 400),
          ),
        )
      : 0;

  const contentW = Math.max(titleBlockWidth, descriptionBlockWidth) + iconGutter;
  const descGap = descriptionLines.length > 0 ? 6 : 0;
  const contentH = titleBlockHeight + descGap + descriptionBlockHeight;

  let width = Math.max(node.shape === "text" ? 48 : 136, Math.ceil(contentW + paddingX * 2));
  let height = Math.max(node.shape === "text" ? 28 : 56, Math.ceil(contentH + paddingY * 2));

  // Diamonds have inscribed usable area ~0.55x of bounding box
  if (node.shape === "diamond") {
    width = Math.max(176, Math.ceil(width * 1.38));
    height = Math.max(96, Math.ceil(height * 1.48));
  } else if (node.shape === "ellipse") {
    width = Math.max(150, Math.ceil(width * 1.14));
    height = Math.max(64, Math.ceil(height * 1.18));
  }

  const result: MeasuredNodeGeometry = {
    width,
    height,
    titleLines,
    descriptionLines,
    titleBlockWidth,
    titleBlockHeight,
    descriptionBlockWidth,
    descriptionBlockHeight,
    paddingX,
    paddingY,
    fontFamily,
    titleFontSize,
    descriptionFontSize,
    lineHeight,
  };
  setBounded(measureCache, cacheKey, result);
  return result;
}

export function measureEdgeLabelSize(label: string, fontSize = 13, fontFamily = 2): MeasuredLabelSize {
  const trimmed = label.trim();
  const key = `${trimmed}|${fontSize}|${fontFamily}`;
  const cached = labelCache.get(key);
  if (cached) return cached;

  const lines = wrapTextLines(trimmed, 140, fontSize, fontFamily, 500);
  const lineH = Math.ceil(fontSize * 1.22);
  const maxW = Math.max(...lines.map((l) => measureLineWidth(l, fontSize, fontFamily, 500)), 24);
  const res: MeasuredLabelSize = {
    width: Math.ceil(maxW + 14),
    height: Math.ceil(lines.length * lineH + 8),
    lines,
  };
  setBounded(labelCache, key, res);
  return res;
}
