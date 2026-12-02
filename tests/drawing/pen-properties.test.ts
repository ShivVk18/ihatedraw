import { describe, expect, it } from "vitest";
import {
  PEN_MAX_WIDTH,
  PEN_MIN_WIDTH,
  PEN_WIDTH_PRESETS,
  clampPenOpacity,
  clampPenWidth,
  getStrokePreviewDiameter,
  toExcalidrawAppStatePatch,
  toFreeDrawElementPatch,
} from "@/drawing/pen-properties";

describe("Pen properties mapping", () => {
  it("exposes the 6 expected stroke-width presets with monotonically increasing visual preview sizes", () => {
    expect(PEN_WIDTH_PRESETS).toEqual([1, 2, 3, 4, 6, 8]);
    const diameters = PEN_WIDTH_PRESETS.map((w) => getStrokePreviewDiameter(w));
    for (let i = 1; i < diameters.length; i++) {
      expect(diameters[i]!).toBeGreaterThan(diameters[i - 1]!);
    }
  });

  it("clamps custom stroke widths and opacities safely", () => {
    expect(clampPenWidth(5.5)).toBe(5.5);
    expect(clampPenWidth(0)).toBe(PEN_MIN_WIDTH);
    expect(clampPenWidth(100)).toBe(PEN_MAX_WIDTH);
    expect(clampPenWidth(Number.NaN)).toBe(2);

    expect(clampPenOpacity(60)).toBe(60);
    expect(clampPenOpacity(-10)).toBe(0);
    expect(clampPenOpacity(150)).toBe(100);
    expect(clampPenOpacity(Number.NaN)).toBe(100);
  });

  it("maps pen properties to Excalidraw appState for newly drawn strokes", () => {
    expect(
      toExcalidrawAppStatePatch({
        strokeWidth: 6,
        strokeColor: "#C94832",
        opacity: 75,
      }),
    ).toEqual({
      currentItemStrokeWidth: 6,
      currentItemStrokeColor: "#C94832",
      currentItemOpacity: 75,
    });

    expect(toExcalidrawAppStatePatch({ strokeWidth: 3.5 })).toEqual({
      currentItemStrokeWidth: 3.5,
    });
  });

  it("maps pen properties to Excalidraw freedraw element patches for selected strokes", () => {
    expect(
      toFreeDrawElementPatch({
        strokeWidth: 8,
        strokeColor: "#2B2A28",
        opacity: 50,
      }),
    ).toEqual({
      strokeWidth: 8,
      strokeColor: "#2B2A28",
      opacity: 50,
    });

    expect(toFreeDrawElementPatch({ opacity: 60 })).toEqual({
      opacity: 60,
    });
  });
});
