/**
 * Real property mapping for Excalidraw `freedraw` strokes.
 *
 * Excalidraw 0.18.1 renders `freedraw` elements via `perfect-freehand`'s
 * `getStroke` as a filled closed polygon path (`strokeColor` + `opacity` +
 * `size = strokeWidth * 4.25`). It does not apply `strokeStyle`
 * (`dashed`/`dotted`) or `lineCap` (`round`/`square`) to `freedraw` elements,
 * so only supported properties (`strokeWidth`, `strokeColor`, `opacity`) are
 * mapped here.
 */

export const PEN_WIDTH_PRESETS = [1, 2, 3, 4, 6, 8] as const;
export const PEN_MIN_WIDTH = 0.5;
export const PEN_MAX_WIDTH = 24;

export interface PenStylePatch {
  strokeWidth?: number;
  strokeColor?: string;
  opacity?: number;
}

export function clampPenWidth(value: number): number {
  if (!Number.isFinite(value)) return 2;
  const clamped = Math.max(PEN_MIN_WIDTH, Math.min(PEN_MAX_WIDTH, value));
  return Math.round(clamped * 10) / 10;
}

export function clampPenOpacity(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.round(Math.max(0, Math.min(100, value)));
}

/**
 * Computes a proportional visual dot/stroke diameter (in CSS px) for the
 * preset preview button so 1px..8px presets are clearly distinguishable.
 */
export function getStrokePreviewDiameter(width: number): number {
  const safe = clampPenWidth(width);
  return Math.max(2, Math.min(14, Math.round(safe * 1.5 + 1)));
}

export function toExcalidrawAppStatePatch(patch: PenStylePatch): {
  currentItemStrokeWidth?: number;
  currentItemStrokeColor?: string;
  currentItemOpacity?: number;
} {
  const appState: {
    currentItemStrokeWidth?: number;
    currentItemStrokeColor?: string;
    currentItemOpacity?: number;
  } = {};
  if (patch.strokeWidth !== undefined) {
    appState.currentItemStrokeWidth = clampPenWidth(patch.strokeWidth);
  }
  if (patch.strokeColor !== undefined) {
    appState.currentItemStrokeColor = patch.strokeColor;
  }
  if (patch.opacity !== undefined) {
    appState.currentItemOpacity = clampPenOpacity(patch.opacity);
  }
  return appState;
}

export function toFreeDrawElementPatch(patch: PenStylePatch): {
  strokeWidth?: number;
  strokeColor?: string;
  opacity?: number;
} {
  const elPatch: {
    strokeWidth?: number;
    strokeColor?: string;
    opacity?: number;
  } = {};
  if (patch.strokeWidth !== undefined) {
    elPatch.strokeWidth = clampPenWidth(patch.strokeWidth);
  }
  if (patch.strokeColor !== undefined) {
    elPatch.strokeColor = patch.strokeColor;
  }
  if (patch.opacity !== undefined) {
    elPatch.opacity = clampPenOpacity(patch.opacity);
  }
  return elPatch;
}
