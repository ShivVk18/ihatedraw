/**
 * Pure SVG / PNG vector renderer for SketchDoc's CanvasElement model.
 * Used both for export (SVG & PNG) and thumbnail generation without any
 * external canvas library dependency.
 */
import { textLines } from "./container-text";
import type { AppState, Arrowhead, BinaryFiles, CanvasElement, StrokeStyle } from "@sketchdoc/core/canvas-types";
import { canvasColors, canvasTheme } from "@sketchdoc/ui/tokens";

export function fontStackForFamily(fontFamily?: number): string {
  switch (fontFamily) {
    case 3:
      return 'var(--font-jetbrains-mono), "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
    case 5:
      return 'var(--font-instrument-serif), "Instrument Serif", Georgia, "Times New Roman", serif';
    // Family 1 was the handwritten font; it renders as Inter Tight now (ADR-018).
    case 1:
    case 2:
    default:
      return 'var(--font-inter-tight), "Inter Tight", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  }
}

/** Sticky note outline: 6px top-left corner, 16px elsewhere. */
export function stickyPath(x: number, y: number, w: number, h: number): string {
  const r = Math.max(0, Math.min(16, w / 2, h / 2));
  const t = Math.max(0, Math.min(6, w / 2, h / 2));
  return [
    `M ${x + t} ${y}`,
    `H ${x + w - r}`,
    `Q ${x + w} ${y} ${x + w} ${y + r}`,
    `V ${y + h - r}`,
    `Q ${x + w} ${y + h} ${x + w - r} ${y + h}`,
    `H ${x + r}`,
    `Q ${x} ${y + h} ${x} ${y + h - r}`,
    `V ${y + t}`,
    `Q ${x} ${y} ${x + t} ${y}`,
    "Z",
  ].join(" ");
}

export function strokeDashArrayForStyle(style: StrokeStyle | undefined, width: number): string | undefined {
  if (style === "dashed") return `${Math.max(6, width * 4)} ${Math.max(4, width * 2.5)}`;
  if (style === "dotted") return `${Math.max(1.5, width)} ${Math.max(3, width * 2)}`;
  return undefined;
}

export function buildSmoothFreehandPath(points: readonly (readonly [number, number])[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const [x, y] = points[0]!;
    return `M ${x.toFixed(2)} ${y.toFixed(2)} L ${(x + 0.1).toFixed(2)} ${(y + 0.1).toFixed(2)}`;
  }
  const [x0, y0] = points[0]!;
  let d = `M ${x0.toFixed(2)} ${y0.toFixed(2)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [cx, cy] = points[i]!;
    const [nx, ny] = points[i + 1]!;
    const mx = (cx + nx) / 2;
    const my = (cy + ny) / 2;
    d += ` Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${mx.toFixed(2)} ${my.toFixed(2)}`;
  }
  const [lx, ly] = points[points.length - 1]!;
  d += ` L ${lx.toFixed(2)} ${ly.toFixed(2)}`;
  return d;
}

export function polygonPointsForShape(el: CanvasElement): string {
  const { x, y, width: w, height: h } = el;
  if (el.type === "diamond") {
    return [
      `${x + w / 2},${y}`,
      `${x + w},${y + h / 2}`,
      `${x + w / 2},${y + h}`,
      `${x},${y + h / 2}`,
    ].join(" ");
  }
  if (el.type === "triangle") {
    return [`${x + w / 2},${y}`, `${x + w},${y + h}`, `${x},${y + h}`].join(" ");
  }
  if (el.type === "hexagon") {
    const dx = w * 0.25;
    return [
      `${x + dx},${y}`,
      `${x + w - dx},${y}`,
      `${x + w},${y + h / 2}`,
      `${x + w - dx},${y + h}`,
      `${x + dx},${y + h}`,
      `${x},${y + h / 2}`,
    ].join(" ");
  }
  if (el.type === "star") {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rxOuter = w / 2;
    const ryOuter = h / 2;
    const rxInner = rxOuter * 0.42;
    const ryInner = ryOuter * 0.42;
    const pts: string[] = [];
    for (let i = 0; i < 10; i++) {
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      const rx = i % 2 === 0 ? rxOuter : rxInner;
      const ry = i % 2 === 0 ? ryOuter : ryInner;
      pts.push(`${(cx + rx * Math.cos(angle)).toFixed(2)},${(cy + ry * Math.sin(angle)).toFixed(2)}`);
    }
    return pts.join(" ");
  }
  return "";
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function renderArrowheadSvg(
  tip: readonly [number, number],
  prev: readonly [number, number],
  kind: Arrowhead,
  strokeColor: string,
  strokeWidth: number,
): string {
  if (!kind) return "";
  const angle = Math.atan2(tip[1] - prev[1], tip[0] - prev[0]);
  const size = Math.max(8, strokeWidth * 3.5 + 4);
  if (kind === "dot") {
    const r = Math.max(3, strokeWidth * 1.6);
    return `<circle cx="${tip[0].toFixed(2)}" cy="${tip[1].toFixed(2)}" r="${r.toFixed(2)}" fill="${escapeXml(strokeColor)}" />`;
  }
  if (kind === "bar") {
    const p1x = tip[0] + size * 0.45 * Math.cos(angle + Math.PI / 2);
    const p1y = tip[1] + size * 0.45 * Math.sin(angle + Math.PI / 2);
    const p2x = tip[0] + size * 0.45 * Math.cos(angle - Math.PI / 2);
    const p2y = tip[1] + size * 0.45 * Math.sin(angle - Math.PI / 2);
    return `<line x1="${p1x.toFixed(2)}" y1="${p1y.toFixed(2)}" x2="${p2x.toFixed(2)}" y2="${p2y.toFixed(2)}" stroke="${escapeXml(strokeColor)}" stroke-width="${strokeWidth}" stroke-linecap="round" />`;
  }
  const spread = Math.PI / 6.5;
  const x1 = tip[0] - size * Math.cos(angle - spread);
  const y1 = tip[1] - size * Math.sin(angle - spread);
  const x2 = tip[0] - size * Math.cos(angle + spread);
  const y2 = tip[1] - size * Math.sin(angle + spread);
  if (kind === "triangle") {
    return `<polygon points="${tip[0].toFixed(2)},${tip[1].toFixed(2)} ${x1.toFixed(2)},${y1.toFixed(2)} ${x2.toFixed(2)},${y2.toFixed(2)}" fill="${escapeXml(strokeColor)}" />`;
  }
  return `<polyline points="${x1.toFixed(2)},${y1.toFixed(2)} ${tip[0].toFixed(2)},${tip[1].toFixed(2)} ${x2.toFixed(2)},${y2.toFixed(2)}" fill="none" stroke="${escapeXml(strokeColor)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" />`;
}

export function getElementBounds(el: CanvasElement): { minX: number; minY: number; maxX: number; maxY: number } {
  if ((el.type === "line" || el.type === "arrow" || el.type === "freedraw") && el.points && el.points.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [px, py] of el.points) {
      minX = Math.min(minX, el.x + px);
      minY = Math.min(minY, el.y + py);
      maxX = Math.max(maxX, el.x + px);
      maxY = Math.max(maxY, el.y + py);
    }
    const pad = Math.max(4, el.strokeWidth);
    return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
  }
  return {
    minX: el.x,
    minY: el.y,
    maxX: el.x + Math.max(1, el.width),
    maxY: el.y + Math.max(1, el.height),
  };
}

function renderElementSvg(el: CanvasElement, files: BinaryFiles): string {
  if (el.isDeleted || el.type === "selection") return "";
  const opacity = Math.max(0, Math.min(1, (el.opacity ?? 100) / 100));
  const fill = el.backgroundColor === "transparent" || !el.backgroundColor ? "none" : el.backgroundColor;
  const stroke = el.strokeColor || canvasColors.ink;
  const sw = el.strokeWidth || 2;
  const dash = strokeDashArrayForStyle(el.strokeStyle, sw);
  const dashAttr = dash ? ` stroke-dasharray="${dash}"` : "";

  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const transformAttr = el.angle ? ` transform="rotate(${((el.angle * 180) / Math.PI).toFixed(2)} ${cx.toFixed(2)} ${cy.toFixed(2)})"` : "";

  let inner = "";

  if (el.type === "rectangle") {
    const r = el.roundness ? Math.min(16, Math.min(el.width, el.height) / 4) : 0;
    inner = `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${r}" ry="${r}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${sw}"${dashAttr} />`;
  } else if (el.type === "squircle") {
    const r = Math.min(32, Math.min(el.width, el.height) * 0.28);
    inner = `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${r}" ry="${r}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${sw}"${dashAttr} />`;
  } else if (el.type === "pill") {
    const r = Math.min(el.width, el.height) / 2;
    inner = `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${r}" ry="${r}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${sw}"${dashAttr} />`;
  } else if (el.type === "sticky") {
    const noteBg = el.backgroundColor && el.backgroundColor !== "transparent" ? el.backgroundColor : canvasColors.stickyFill;
    const noteStroke = el.strokeColor || canvasColors.stickyStroke;
    inner = `<path d="${stickyPath(el.x, el.y, el.width, el.height)}" fill="${escapeXml(noteBg)}" stroke="${escapeXml(noteStroke)}" stroke-width="${Math.min(sw, 1.5)}" stroke-linejoin="round" />`;
  } else if (el.type === "frame") {
    const label = el.name ? escapeXml(el.name) : "Frame";
    inner =
      `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="8" ry="8" fill="none" stroke="${escapeXml(stroke)}" stroke-width="1.25" stroke-dasharray="6 4" />` +
      `<text x="${el.x + 8}" y="${el.y - 6}" font-family="${escapeXml(fontStackForFamily(2))}" font-size="11" font-weight="600" fill="${escapeXml(stroke)}">${label}</text>`;
  } else if (el.type === "ellipse") {
    inner = `<ellipse cx="${cx}" cy="${cy}" rx="${Math.max(1, el.width / 2)}" ry="${Math.max(1, el.height / 2)}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${sw}"${dashAttr} />`;
  } else if (el.type === "diamond" || el.type === "triangle" || el.type === "hexagon" || el.type === "star") {
    inner = `<polygon points="${polygonPointsForShape(el)}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linejoin="round"${dashAttr} />`;
  } else if (el.type === "freedraw") {
    const absPts = (el.points ?? []).map(([px, py]) => [el.x + px, el.y + py] as const);
    const d = buildSmoothFreehandPath(absPts);
    if (d) {
      inner = `<path d="${d}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" />`;
    }
  } else if (el.type === "line" || el.type === "arrow") {
    const absPts = (el.points ?? [[0, 0], [el.width, el.height]]).map(
      ([px, py]) => [el.x + px, el.y + py] as const,
    );
    if (absPts.length >= 2) {
      const isCurved = !el.elbowed && el.roundness?.type === 2 && absPts.length === 2;
      if (isCurved) {
        const [x0, y0] = absPts[0]!;
        const [x1, y1] = absPts[1]!;
        const dx = x1 - x0;
        const dy = y1 - y0;
        const horiz = Math.abs(dx) >= Math.abs(dy);
        const c1x = horiz ? x0 + dx / 2 : x0;
        const c1y = horiz ? y0 : y0 + dy / 2;
        const c2x = horiz ? x0 + dx / 2 : x1;
        const c2y = horiz ? y1 : y0 + dy / 2;
        inner = `<path d="M ${x0.toFixed(2)},${y0.toFixed(2)} C ${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${x1.toFixed(2)},${y1.toFixed(2)}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linecap="round"${dashAttr} />`;
        if (el.type === "arrow") {
          if (el.startArrowhead) inner += renderArrowheadSvg([x0, y0], [c1x, c1y], el.startArrowhead, stroke, sw);
          const endKind = el.endArrowhead === undefined ? "arrow" : el.endArrowhead;
          if (endKind) inner += renderArrowheadSvg([x1, y1], [c2x, c2y], endKind, stroke, sw);
        }
      } else {
        const ptsAttr = absPts.map(([px, py]) => `${px.toFixed(2)},${py.toFixed(2)}`).join(" ");
        inner = `<polyline points="${ptsAttr}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${dashAttr} />`;
        if (el.type === "arrow") {
          if (el.startArrowhead) {
            inner += renderArrowheadSvg(absPts[0]!, absPts[1]!, el.startArrowhead, stroke, sw);
          }
          const endKind = el.endArrowhead === undefined ? "arrow" : el.endArrowhead;
          if (endKind) {
            inner += renderArrowheadSvg(absPts[absPts.length - 1]!, absPts[absPts.length - 2]!, endKind, stroke, sw);
          }
        }
      }
    }
  } else if (el.type === "text") {
    const lines = textLines(el);
    const fontSize = el.fontSize ?? 16;
    const lineHeight = el.lineHeight ?? 1.25;
    const step = fontSize * lineHeight;
    const align = el.textAlign ?? "center";
    const anchor = align === "left" ? "start" : align === "right" ? "end" : "middle";
    const textX = align === "left" ? el.x : align === "right" ? el.x + el.width : el.x + el.width / 2;
    const totalH = lines.length * step;
    const startY =
      el.verticalAlign === "top"
        ? el.y + fontSize
        : el.verticalAlign === "bottom"
          ? el.y + el.height - totalH + fontSize
          : el.y + (el.height - totalH) / 2 + fontSize * 0.85;
    const tspans = lines
      .map(
        (line, idx) =>
          `<tspan x="${textX.toFixed(2)}" y="${(startY + idx * step).toFixed(2)}">${escapeXml(line || " ")}</tspan>`,
      )
      .join("");
    const weight = typeof el.customData?.fontWeight === "number" ? ` font-weight="${el.customData.fontWeight}"` : "";
    const chip = el.customData?.chip
      ? `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${Math.min(el.height / 2, 12)}" fill="${canvasTheme.light.chip.fill}" stroke="${canvasTheme.light.chip.stroke}" stroke-width="1" />`
      : "";
    inner = `${chip}<text font-family="${escapeXml(fontStackForFamily(el.fontFamily))}" font-size="${fontSize}"${weight} fill="${escapeXml(stroke)}" text-anchor="${anchor}">${tspans}</text>`;
  } else if (el.type === "image" && el.fileId) {
    const file = files[el.fileId];
    if (file?.dataURL) {
      inner = `<image x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" href="${escapeXml(file.dataURL)}" preserveAspectRatio="none" />`;
    }
  }

  if (!inner) return "";
  return `<g opacity="${opacity.toFixed(3)}"${transformAttr}>${inner}</g>`;
}

export function renderSceneToSvgString(
  elements: readonly CanvasElement[],
  appState: Partial<AppState>,
  files: BinaryFiles,
  opts?: { padding?: number; background?: boolean },
): string {
  const visible = elements.filter((e) => !e.isDeleted && e.type !== "selection");
  const padding = opts?.padding ?? 24;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of visible) {
    const b = getElementBounds(el);
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 400;
    maxY = 300;
  }

  const vx = Math.floor(minX - padding);
  const vy = Math.floor(minY - padding);
  const vw = Math.max(100, Math.ceil(maxX - minX + padding * 2));
  const vh = Math.max(100, Math.ceil(maxY - minY + padding * 2));
  const bg = appState.viewBackgroundColor ?? canvasColors.exportBackground;
  const bgRect = opts?.background !== false ? `<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${escapeXml(bg)}" />` : "";

  const body = visible.map((el) => renderElementSvg(el, files)).join("\n  ");

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}">`,
    bgRect ? `  ${bgRect}` : "",
    `  ${body}`,
    `</svg>`,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function renderSceneToPngBlob(
  elements: readonly CanvasElement[],
  appState: Partial<AppState>,
  files: BinaryFiles,
  opts?: { padding?: number; maxWidthOrHeight?: number; background?: boolean },
): Promise<Blob> {
  const svgStr = renderSceneToSvgString(elements, appState, files, opts);
  const svgBlob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Could not rasterize SVG for PNG export"));
      image.src = url;
    });

    const scaleBase = opts?.maxWidthOrHeight
      ? Math.min(2, opts.maxWidthOrHeight / Math.max(img.width, img.height, 1))
      : 2;
    const width = Math.max(1, Math.round(img.width * scaleBase));
    const height = Math.max(1, Math.round(img.height * scaleBase));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.drawImage(img, 0, 0, width, height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("PNG encoding failed"))),
        "image/png",
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
