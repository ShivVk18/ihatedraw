import { describe, expect, it, vi } from "vitest";
import { compileStructuredDiagram } from "@/ai/compiler";
import { parseStructuredDiagram } from "@/ai/schema";
import {
  adaptiveMs,
  AIConstructionController,
  buildConstructionTimeline,
  DEFAULT_TIMING_RANGES,
  samplePolyline,
} from "@/ai/construction-controller";
import { DEFAULT_CONSTRUCTION_PREFS } from "@/ai/construction-prefs";

function makeSampleCompiled() {
  const diagram = parseStructuredDiagram(
    JSON.stringify({
      nodes: [
        { id: "n1", label: "Client", shape: "rectangle" },
        { id: "n2", label: "Gateway", shape: "rectangle" },
      ],
      edges: [{ from: "n1", to: "n2", label: "HTTPS" }],
    }),
  );
  return compileStructuredDiagram(diagram, "diagram");
}

describe("AIConstructionController & timeline", () => {
  it("uses expected default preferences", () => {
    expect(DEFAULT_CONSTRUCTION_PREFS).toEqual({
      speed: "normal",
      style: "cursor",
      cursorVisible: true,
      pauseBetweenSections: true,
      connectorAnimation: true,
      textReveal: true,
      autoLayout: true,
      respectReducedMotion: true,
    });
  });

  it("orders all node steps strictly before connector steps", () => {
    const compiled = makeSampleCompiled();
    const steps = buildConstructionTimeline(compiled, DEFAULT_CONSTRUCTION_PREFS);

    const lastNodeIdx = steps.findLastIndex((s) => s.kind === "draw-node");
    const firstConnIdx = steps.findIndex((s) => s.kind === "draw-connector");

    expect(lastNodeIdx).toBeGreaterThan(-1);
    expect(firstConnIdx).toBeGreaterThan(lastNodeIdx);
  });

  it("completes immediately when reduced motion or instant style is active", () => {
    const compiled = makeSampleCompiled();
    const onApply = vi.fn();
    const onStatus = vi.fn();
    const onCursor = vi.fn();

    const ctrl = new AIConstructionController(
      compiled,
      DEFAULT_CONSTRUCTION_PREFS,
      true,
      {
        onApplyElements: onApply,
        onRemoveElements: vi.fn(),
        onCursorUpdate: onCursor,
        onStatusChange: onStatus,
      },
    );

    ctrl.start();
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(compiled.allElements);
    expect(onStatus).toHaveBeenLastCalledWith("completed");
    expect(onCursor).toHaveBeenLastCalledWith(expect.objectContaining({ visible: false }));
  });

  it("supports cancel, skip, and non-duplicating replay", () => {
    const compiled = makeSampleCompiled();
    const onApply = vi.fn();
    const onRemove = vi.fn();
    const onStatus = vi.fn();

    const ctrl = new AIConstructionController(
      compiled,
      { ...DEFAULT_CONSTRUCTION_PREFS, style: "instant" },
      false,
      {
        onApplyElements: onApply,
        onRemoveElements: onRemove,
        onCursorUpdate: vi.fn(),
        onStatusChange: onStatus,
      },
    );

    ctrl.start();
    expect(ctrl.getStatus()).toBe("completed");

    ctrl.replay();
    expect(onRemove).toHaveBeenCalledWith(ctrl.getElementIds());
    expect(onApply).toHaveBeenCalledTimes(2);

    ctrl.cancel();
    expect(ctrl.getStatus()).toBe("cancelled");
  });

  it("uses deliberate default timing ranges and scales adaptively", () => {
    const compiled = makeSampleCompiled();
    const steps = buildConstructionTimeline(compiled, DEFAULT_CONSTRUCTION_PREFS);

    const firstConnIdx = steps.findIndex((s) => s.actionLabel === "Routing");
    const nodeMoves = steps.slice(0, firstConnIdx).filter((s) => s.kind === "move-cursor");
    const connMoves = steps.slice(firstConnIdx).filter((s) => s.kind === "move-cursor");
    const draws = steps.filter((s) => s.kind === "draw-node");
    const labels = steps.filter((s) => s.kind === "reveal-label");
    const conns = steps.filter((s) => s.kind === "draw-connector");
    const nodePauses = steps.filter((s) => s.kind === "node-pause" && s.actionLabel === "Reviewing");
    const secPauses = steps.filter((s) => s.kind === "section-pause");

    for (const m of nodeMoves) {
      expect(m.durationMs).toBeGreaterThanOrEqual(700);
      expect(m.durationMs).toBeLessThanOrEqual(1100);
    }
    for (const m of connMoves) {
      expect(m.durationMs).toBeGreaterThanOrEqual(400);
      expect(m.durationMs).toBeLessThanOrEqual(600);
    }
    for (const d of draws) {
      expect(d.durationMs).toBeGreaterThanOrEqual(700);
      expect(d.durationMs).toBeLessThanOrEqual(1000);
    }
    for (const l of labels) {
      expect(l.durationMs).toBeGreaterThanOrEqual(350);
      expect(l.durationMs).toBeLessThanOrEqual(500);
    }
    for (const c of conns) {
      expect(c.durationMs).toBeGreaterThanOrEqual(900);
      expect(c.durationMs).toBeLessThanOrEqual(1400);
      expect(c.pathPoints?.length).toBeGreaterThanOrEqual(2);
    }
    for (const p of nodePauses) {
      expect(p.durationMs).toBeGreaterThanOrEqual(300);
      expect(p.durationMs).toBeLessThanOrEqual(500);
    }
    for (const sp of secPauses) {
      expect(sp.durationMs).toBeGreaterThanOrEqual(800);
      expect(sp.durationMs).toBeLessThanOrEqual(1200);
    }

    // Geometry scaling & speed multipliers
    const shortMove = adaptiveMs(DEFAULT_TIMING_RANGES.cursorMove, 0.1, 0, "normal");
    const longMove = adaptiveMs(DEFAULT_TIMING_RANGES.cursorMove, 0.9, 0, "normal");
    expect(longMove).toBeGreaterThan(shortMove);

    const slowDraw = adaptiveMs(DEFAULT_TIMING_RANGES.nodeOutline, 0.5, 1, "slow");
    const fastDraw = adaptiveMs(DEFAULT_TIMING_RANGES.nodeOutline, 0.5, 1, "fast");
    expect(slowDraw).toBeGreaterThan(fastDraw);
  });

  it("samples orthogonal connector waypoints smoothly and scales to large diagrams", () => {
    const mid = samplePolyline(
      [
        { x: 0, y: 0 },
        { x: 0, y: 100 },
        { x: 100, y: 100 },
      ],
      0.5,
    );
    expect(mid).toEqual({ x: 0, y: 100 });

    for (const count of [2, 8, 24]) {
      const nodes = Array.from({ length: count }, (_, i) => ({
        id: `n${i}`,
        label: `Service ${i}`,
        shape: "rectangle" as const,
      }));
      const edges = Array.from({ length: count - 1 }, (_, i) => ({
        from: `n${i}`,
        to: `n${i + 1}`,
      }));
      const compiled = compileStructuredDiagram({ nodes, edges }, "diagram");
      const steps = buildConstructionTimeline(compiled, DEFAULT_CONSTRUCTION_PREFS);
      expect(steps.filter((s) => s.kind === "draw-node")).toHaveLength(count);
      expect(steps.filter((s) => s.kind === "draw-connector")).toHaveLength(count - 1);
    }
  });
});
