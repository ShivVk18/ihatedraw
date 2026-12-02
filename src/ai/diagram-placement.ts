import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

export function createDiagramId(): string {
  return `diag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Computes a collision-free canvas origin for a new independent diagram,
 * placing it to the right of existing non-deleted elements with comfortable spacing.
 */
export function findAvailableDiagramOrigin(
  existingElements: readonly ExcalidrawElement[],
  gap = 140,
): { x: number; y: number } {
  const active = existingElements.filter((el) => !el.isDeleted);
  if (active.length === 0) {
    return { x: 160, y: 140 };
  }

  let minY = Infinity;
  let maxX = -Infinity;
  for (const el of active) {
    const elMaxX = el.x + (el.width || 0);
    if (elMaxX > maxX) maxX = elMaxX;
    if (el.y < minY) minY = el.y;
  }

  return {
    x: Math.round(maxX + gap),
    y: Math.round(Number.isFinite(minY) ? minY : 140),
  };
}
