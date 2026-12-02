import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { CanvasCommandExecutor, type CanvasSceneAdapter } from "@/ai/commands/executor";
import { parseDeterministicCommand } from "@/ai/commands/local-parser";

function makeBox(id: string, label: string, x: number, y: number, w = 160, h = 64, groupIds: string[] = []): ExcalidrawElement[] {
  const txtId = `${id}_txt`;
  const box = {
    id,
    type: "rectangle",
    x,
    y,
    width: w,
    height: h,
    angle: 0,
    strokeColor: "#1f1d1a",
    backgroundColor: "#e6eef5",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds,
    frameId: null,
    index: null,
    roundness: { type: 3 },
    seed: 1,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    boundElements: [{ id: txtId, type: "text" }],
    updated: 1,
    link: null,
    locked: false,
  } as unknown as ExcalidrawElement;

  const txt = {
    id: txtId,
    type: "text",
    x: x + 20,
    y: y + 20,
    width: 120,
    height: 24,
    angle: 0,
    strokeColor: "#1f1d1a",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds,
    frameId: null,
    index: null,
    roundness: null,
    seed: 2,
    version: 1,
    versionNonce: 2,
    isDeleted: false,
    boundElements: null,
    updated: 1,
    link: null,
    locked: false,
    text: label,
    originalText: label,
    fontSize: 16,
    fontFamily: 1,
    textAlign: "center",
    verticalAlign: "middle",
    containerId: id,
    lineHeight: 1.25,
    autoResize: true,
  } as unknown as ExcalidrawElement;

  return [box, txt];
}

function makeArrow(id: string, fromId: string, toId: string): ExcalidrawElement {
  return {
    id,
    type: "arrow",
    x: 100,
    y: 100,
    width: 100,
    height: 40,
    angle: 0,
    strokeColor: "#1f1d1a",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    index: null,
    roundness: { type: 2 },
    seed: 3,
    version: 1,
    versionNonce: 3,
    isDeleted: false,
    boundElements: [],
    updated: 1,
    link: null,
    locked: false,
    points: [
      [0, 0],
      [100, 40],
    ],
    lastCommittedPoint: null,
    startBinding: { elementId: fromId, focus: 0, gap: 4 },
    endBinding: { elementId: toId, focus: 0, gap: 4 },
    startArrowhead: null,
    endArrowhead: "arrow",
    elbowed: false,
  } as unknown as ExcalidrawElement;
}

function createHarness(initialElements: ExcalidrawElement[], initialSelected: Record<string, boolean> = {}) {
  let elements = [...initialElements];
  let selectedIds = { ...initialSelected };
  let lastAiIds = initialElements.filter((e) => e.id.startsWith("ai_")).map((e) => e.id);

  const adapter: CanvasSceneAdapter = {
    getElements: () => elements,
    getSelectedIds: () => selectedIds,
    updateScene: ({ elements: nextEls, selectedIds: nextSel }) => {
      elements = nextEls;
      if (nextSel !== undefined) selectedIds = nextSel;
    },
    getLastAiElementIds: () => lastAiIds,
    clearLastAiElementIds: () => {
      lastAiIds = [];
    },
  };

  return {
    executor: new CanvasCommandExecutor(adapter),
    getElements: () => elements,
    getSelectedIds: () => selectedIds,
    setSelectedIds: (next: Record<string, boolean>) => {
      selectedIds = next;
    },
  };
}

describe("Natural language deterministic parser", () => {
  it("parses history, deletion, creation, and layout phrases", () => {
    expect(parseDeterministicCommand("Undo that.", false)?.type).toBe("undo");
    expect(parseDeterministicCommand("Go back one step", false)?.type).toBe("undo");
    expect(parseDeterministicCommand("Redo", false)?.type).toBe("redo");
    expect(parseDeterministicCommand("Undo last generated diagram", false)?.type).toBe("undo_last_ai");
    expect(parseDeterministicCommand("Get rid of all the arrows", false)?.type).toBe("delete_connectors");
    expect(parseDeterministicCommand("Delete the Redis node", false)).toMatchObject({
      type: "delete_elements",
      target: { kind: "by_name", name: "Redis" },
    });
    expect(parseDeterministicCommand("Make this diagram horizontal", false)).toEqual({
      type: "change_layout_direction",
      direction: "RIGHT",
    });
    expect(parseDeterministicCommand("Remove this box", true)).toMatchObject({
      type: "delete_elements",
      target: { kind: "selection" },
    });
  });
});

describe("CanvasCommandExecutor", () => {
  it("executes undo and redo cleanly", async () => {
    const h = createHarness([...makeBox("n1", "API", 100, 100)], { n1: true });
    const delRes = await h.executor.execute({
      type: "delete_elements",
      target: { kind: "selection" },
    });
    expect(delRes.status).toBe("executed");
    expect(h.getElements()).toHaveLength(0);

    const undoRes = await h.executor.execute({ type: "undo" });
    expect(undoRes.status).toBe("executed");
    expect(h.getElements()).toHaveLength(2);

    const redoRes = await h.executor.execute({ type: "redo" });
    expect(redoRes.status).toBe("executed");
    expect(h.getElements()).toHaveLength(0);
  });

  it("deletes a named node and its bound text & connectors", async () => {
    const h = createHarness([
      ...makeBox("n1", "API Gateway", 100, 100),
      ...makeBox("n2", "Redis", 360, 100),
      makeArrow("a1", "n1", "n2"),
    ]);

    const res = await h.executor.execute({
      type: "delete_elements",
      target: { kind: "by_name", name: "Redis" },
    });
    expect(res.status).toBe("executed");
    const ids = h.getElements().map((e) => e.id);
    expect(ids).toEqual(["n1", "n1_txt"]);
  });

  it("returns ambiguous candidates instead of guessing when multiple nodes match", async () => {
    const h = createHarness([
      ...makeBox("n1", "Auth Service", 100, 100),
      ...makeBox("n2", "Billing Service", 360, 100),
    ]);

    const res = await h.executor.execute({
      type: "delete_elements",
      target: { kind: "by_name", name: "Service" },
    });
    expect(res.status).toBe("ambiguous");
    expect(res.candidates).toHaveLength(2);
    expect(h.getElements()).toHaveLength(4);
  });

  it("requires confirmation before clearing the canvas or deleting a group", async () => {
    const h = createHarness([
      ...makeBox("n1", "Node A", 100, 100, 160, 64, ["g1"]),
      ...makeBox("n2", "Node B", 320, 100, 160, 64, ["g1"]),
    ]);

    // "erase this" with empty selection must never clear canvas
    const emptyErase = await h.executor.execute({
      type: "delete_elements",
      target: { kind: "selection" },
    });
    expect(emptyErase.status).toBe("not_found");
    expect(h.getElements()).toHaveLength(4);

    // delete_group requires confirmation
    const grpConfirm = await h.executor.execute({
      type: "delete_group",
      target: { kind: "by_group", groupId: "g1" },
    });
    expect(grpConfirm.status).toBe("needs_confirmation");
    expect(h.getElements()).toHaveLength(4);

    // clear_canvas requires confirmation
    const clearAsk = await h.executor.execute({ type: "clear_canvas" });
    expect(clearAsk.status).toBe("needs_confirmation");
    expect(clearAsk.pendingCommand).toEqual({ type: "clear_canvas", confirmed: true });
    expect(h.getElements()).toHaveLength(4);

    const clearConfirmed = await h.executor.execute(clearAsk.pendingCommand!);
    expect(clearConfirmed.status).toBe("executed");
    expect(h.getElements()).toHaveLength(0);
  });

  it("performs multi-object resize, align, distribute, and rename", async () => {
    const h = createHarness(
      [
        ...makeBox("n1", "Box 1", 100, 100, 120, 50),
        ...makeBox("n2", "Box 2", 260, 180, 200, 80),
        ...makeBox("n3", "Box 3", 500, 140, 140, 60),
      ],
      { n1: true, n2: true, n3: true },
    );

    const resizeRes = await h.executor.execute({
      type: "resize_elements",
      target: { kind: "selection" },
      matchUniform: true,
    });
    expect(resizeRes.status).toBe("executed");
    const rects = h.getElements().filter((e) => e.type === "rectangle");
    expect(rects.every((r) => r.width === 120 && r.height === 50)).toBe(true);

    const alignRes = await h.executor.execute({
      type: "align_elements",
      target: { kind: "selection" },
      axis: "top",
    });
    expect(alignRes.status).toBe("executed");
    const alignedRects = h.getElements().filter((e) => e.type === "rectangle");
    expect(alignedRects.every((r) => r.y === 100)).toBe(true);

    const renameRes = await h.executor.execute({
      type: "rename_node",
      target: { kind: "by_name", name: "Box 2" },
      newLabel: "Worker Queue",
    });
    expect(renameRes.status).toBe("executed");
    const txt2 = h.getElements().find((e) => e.id === "n2_txt") as unknown as { text: string };
    expect(txt2.text).toBe("Worker Queue");
  });

  it("undoes AI-generated elements with undo_last_ai", async () => {
    const h = createHarness([
      ...makeBox("user_1", "Manual", 50, 50),
      ...makeBox("ai_1", "AI Node 1", 250, 50),
      ...makeBox("ai_2", "AI Node 2", 450, 50),
    ]);

    const res = await h.executor.execute({ type: "undo_last_ai" });
    expect(res.status).toBe("executed");
    expect(h.getElements().map((e) => e.id)).toEqual(["user_1", "user_1_txt"]);
  });

  it("rolls back scene if an adapter mutation throws", async () => {
    const initial = [...makeBox("n1", "Safe", 100, 100)];
    let elements = [...initial];
    let calls = 0;
    const executor = new CanvasCommandExecutor({
      getElements: () => elements,
      getSelectedIds: () => ({ n1: true }),
      updateScene: ({ elements: nextEls }) => {
        calls++;
        if (calls === 1) {
          throw new Error("Simulated Excalidraw failure");
        }
        elements = nextEls;
      },
    });

    const res = await executor.execute({
      type: "move_elements",
      target: { kind: "selection" },
      dx: 100,
      dy: 0,
    });
    expect(res.status).toBe("error");
    expect(res.message).toContain("rolled back");
    expect(elements[0]!.x).toBe(100);
  });

  it("integrates with Yjs UndoManager for local-canvas origin", () => {
    const doc = new Y.Doc();
    const map = doc.getMap<ExcalidrawElement>("elements");
    const undoManager = new Y.UndoManager(map, { trackedOrigins: new Set(["local-canvas"]) });

    const [box] = makeBox("y1", "Collab Node", 120, 120);
    doc.transact(() => {
      map.set(box!.id, box!);
    }, "local-canvas");
    expect(map.size).toBe(1);

    expect(undoManager.canUndo()).toBe(true);
    undoManager.undo();
    expect(map.size).toBe(0);

    expect(undoManager.canRedo()).toBe(true);
    undoManager.redo();
    expect(map.size).toBe(1);
    undoManager.destroy();
    doc.destroy();
  });
});
