import type { CanvasElement } from "@sketchdoc/core/canvas-types";

/** Axis-aligned rectangle in scene (world) coordinates. */
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MinMax {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Scene-space bounds of one element. Lines, arrows and pen strokes use their points. */
export function getElementBounds(el: CanvasElement): MinMax {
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

/** Union bounds of live elements, or null when there are none. */
export function unionBounds(elements: readonly CanvasElement[]): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    if (el.isDeleted) continue;
    const b = getElementBounds(el);
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function intersects(a: Bounds, b: Bounds): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** True when `inner` lies fully inside `outer` shrunk by `pad` on every side. */
export function contains(outer: Bounds, inner: Bounds, pad = 0): boolean {
  return (
    inner.x >= outer.x + pad &&
    inner.y >= outer.y + pad &&
    inner.x + inner.width <= outer.x + outer.width - pad &&
    inner.y + inner.height <= outer.y + outer.height - pad
  );
}
