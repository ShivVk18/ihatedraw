import { describe, expect, it } from "vitest";
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import { createMockCanvasHandle } from "../handle.mock";
import { toDiagramPort } from "../diagram-port";
import { intersects, unionBounds } from "../geometry";

function box(id: string, x: number, y: number, w = 160, h = 60, extra: Partial<CanvasElement> = {}): CanvasElement {
  return {
    id, type: "rectangle", x, y, width: w, height: h, angle: 0, strokeColor: "#000", backgroundColor: "#fff",
    fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid", roundness: null, roughness: 0, opacity: 100, seed: 1,
    version: 1, versionNonce: 1, isDeleted: false, groupIds: [], frameId: null, boundElements: null, updated: 1,
    locked: false, ...extra,
  };
}

describe("CanvasHandle adapter", () => {
  it("records one undo step for a committed transaction", () => {
    const h = createMockCanvasHandle({ elements: [box("a", 0, 0)] });
    const tx = h.beginTransaction("Make a diagram");
    h.insertElements([box("b", 300, 0)], { transaction: tx });
    h.insertElements([box("c", 600, 0)], { transaction: tx });
    h.updateElements([{ id: "a", x: 50 }], { transaction: tx });
    expect(h.undoDepth).toBe(0);
    tx.commit();
    expect(h.undoDepth).toBe(1);
    expect(h.getElements().map((e) => e.id).sort()).toEqual(["a", "b", "c"]);
    expect(h.undo()).toBe(true);
    expect(h.getElements().map((e) => e.id)).toEqual(["a"]);
    expect(h.getElements()[0]!.x).toBe(0);
  });

  it("rolls back without an undo entry", () => {
    const h = createMockCanvasHandle({ elements: [box("a", 0, 0)] });
    const tx = h.beginTransaction("x");
    h.insertElements([box("b", 300, 0)], { transaction: tx });
    h.removeElements(["a"], { transaction: tx });
    tx.rollback();
    expect(h.undoDepth).toBe(0);
    expect(h.getElements().map((e) => e.id)).toEqual(["a"]);
    expect(() => h.insertElements([box("z", 0, 0)], { transaction: tx })).toThrow();
  });

  it("a write outside a transaction is its own undo step; history:false is none", () => {
    const h = createMockCanvasHandle();
    h.insertElements([box("a", 0, 0)]);
    expect(h.undoDepth).toBe(1);
    h.updateElements([{ id: "a", y: 10 }], { history: false });
    expect(h.undoDepth).toBe(1);
  });

  it("marks agent inserts with customData.createdBy", () => {
    const h = createMockCanvasHandle();
    h.insertElements([box("a", 0, 0, 10, 10, { customData: { role: "step" } })], { appear: "agent" });
    expect(h.getElements()[0]!.customData).toEqual({ role: "step", createdBy: "agent" });
  });

  it("removes bound text together with its container", () => {
    const h = createMockCanvasHandle({ elements: [box("a", 0, 0), box("t", 0, 0, 10, 10, { type: "text", containerId: "a" })] });
    h.removeElements(["a"]);
    expect(h.getElements()).toHaveLength(0);
  });

  it("findFreeSpace never overlaps existing content", () => {
    const h = createMockCanvasHandle({ elements: [box("a", 0, 0, 400, 300), box("b", 520, 0, 200, 200)] });
    for (const side of ["right", "below", "auto"] as const) {
      const size = { width: 500, height: 400 };
      const p = h.findFreeSpace(size, { side });
      const placed = { ...p, ...size };
      for (const el of h.getElements()) expect(intersects(placed, unionBounds([el])!)).toBe(false);
    }
  });

  it("findFreeSpace centres in the viewport on an empty board", () => {
    const h = createMockCanvasHandle({ viewport: { width: 800, height: 600 } });
    expect(h.findFreeSpace({ width: 200, height: 100 })).toEqual({ x: 300, y: 250 });
  });

  it("camera promises resolve and the viewport reports the visible rect", async () => {
    const h = createMockCanvasHandle({ elements: [box("a", 1000, 1000)], viewport: { width: 800, height: 600 } });
    await h.scrollToContent(["a"], { fitToContent: true });
    await h.panTo({ x: 0, y: 0, width: 100, height: 100 }, { zoom: 0.5 });
    const v = h.getViewport();
    expect(v.zoom).toBe(0.5);
    expect(v.visible.width).toBe(1600);
    expect(h.reducedMotion).toBe(true);
  });

  it("tools, selection and events", () => {
    const h = createMockCanvasHandle({ elements: [box("a", 0, 0)] });
    h.setActiveTool("sticky");
    expect(h.getActiveTool()).toBe("sticky");
    h.select(["a"]);
    expect(h.getSelectedIds()).toEqual(["a"]);
    expect(h.calls.map((c) => c.method)).toContain("select");
  });
});

describe("toDiagramPort", () => {
  it("upserts live, commits as one undo step and stamps agent elements", () => {
    const h = createMockCanvasHandle({ elements: [box("mine", 0, 0)] });
    const port = toDiagramPort(h);
    port.upsertElements([box("ai_sk1", 300, 0)]);
    port.upsertElements([box("ai_n1", 300, 0)]);
    port.removeElements(["ai_sk1"]);
    expect(h.undoDepth).toBe(0);
    port.commitElements([box("ai_n1", 300, 0), box("ai_n2", 600, 0)], { label: "AI diagram" });
    expect(h.undoDepth).toBe(1);
    expect(port.getSceneElements().map((e) => e.id).sort()).toEqual(["ai_n1", "ai_n2", "mine"]);
    expect(port.getSceneElements().find((e) => e.id === "ai_n2")!.customData?.createdBy).toBe("agent");
    h.undo();
    expect(port.getSceneElements().map((e) => e.id)).toEqual(["mine"]);
  });

  it("a cancelled run and a stray remove leave no undo entry", () => {
    const h = createMockCanvasHandle({ elements: [box("mine", 0, 0)] });
    const port = toDiagramPort(h);
    port.removeElements(["nothing"]);
    port.upsertElements([box("ai_sk1", 300, 0)]);
    port.removeElements(["ai_sk1"]);
    expect(h.undoDepth).toBe(0);
    expect(port.getSceneElements().map((e) => e.id)).toEqual(["mine"]);
  });

  it("maps presence and viewport", () => {
    const h = createMockCanvasHandle({ viewport: { width: 800, height: 600, zoom: 2 } });
    const port = toDiagramPort(h);
    port.setAgentPresence?.({ x: 1, y: 2, action: "drawing" });
    expect(h.agentCursor).toEqual({ x: 1, y: 2, label: "drawing" });
    expect(h.agentBusy).toEqual({ busy: true, status: "drawing" });
    port.setAgentPresence?.(null);
    expect(h.agentBusy.busy).toBe(false);
    expect(port.getViewport()).toEqual({ x: -0, y: -0, width: 400, height: 300, zoom: 2 });
  });
});
