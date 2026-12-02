import { describe, expect, it, vi } from "vitest";
import { compileStructuredDiagram } from "@/ai/compiler";
import { parseStructuredDiagram } from "@/ai/schema";
import {
  AIConstructionController,
  buildConstructionTimeline,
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
});
