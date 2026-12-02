import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { CanvasCommandExecutor, type CanvasSceneAdapter } from "@/ai/commands/executor";
import { classifyPromptIntent, parseDeterministicCommand } from "@/ai/commands/local-parser";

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

    // All style/fill/border/opacity/rename/rotate/align/distribute/connect NLP variants
    expect(parseDeterministicCommand("change fill of Dashboard to blue", false)).toEqual({
      type: "style_elements",
      target: { kind: "by_name", name: "Dashboard" },
      fill: "#E6EEF5",
    });
    expect(parseDeterministicCommand("change Dashboard's fill to blue", false)).toEqual({
      type: "style_elements",
      target: { kind: "by_name", name: "Dashboard" },
      fill: "#E6EEF5",
    });
    expect(parseDeterministicCommand("make Dashboard blue", false)).toEqual({
      type: "style_elements",
      target: { kind: "by_name", name: "Dashboard" },
      fill: "#E6EEF5",
    });
    expect(parseDeterministicCommand("set the border of Dashboard to red", false)).toEqual({
      type: "style_elements",
      target: { kind: "by_name", name: "Dashboard" },
      stroke: "#C94F36",
    });
    expect(parseDeterministicCommand("make Dashboard 50% opacity", false)).toEqual({
      type: "style_elements",
      target: { kind: "by_name", name: "Dashboard" },
      opacity: 50,
    });
    expect(parseDeterministicCommand("change label of Login Page to Sign In", false)).toEqual({
      type: "rename_node",
      target: { kind: "by_name", name: "Login Page" },
      newLabel: "Sign In",
    });
    expect(parseDeterministicCommand("rotate Dashboard by 45 degrees", false)).toEqual({
      type: "rotate_elements",
      target: { kind: "by_name", name: "Dashboard" },
      angleDeg: 45,
    });
    expect(parseDeterministicCommand("align selected left", true)).toEqual({
      type: "align_elements",
      target: { kind: "selection" },
      axis: "left",
    });
    expect(parseDeterministicCommand("distribute selected horizontally", true)).toEqual({
      type: "distribute_elements",
      target: { kind: "selection" },
      axis: "horizontal",
    });
    expect(parseDeterministicCommand("connect User to Dashboard labeled Direct", false)).toEqual({
      type: "create_connector",
      from: { kind: "by_name", name: "User" },
      to: { kind: "by_name", name: "Dashboard" },
      label: "Direct",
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

  it("executes A-F non-regenerating edits (rename, style, move, insert between, undo/redo, delete)", async () => {
    const h = createHarness([
      ...makeBox("u", "User", 200, 100),
      ...makeBox("lp", "Login Page", 200, 240),
      ...makeBox("as", "Authentication Service", 200, 380),
      ...makeBox("vc", "Validate Credentials", 200, 520),
      ...makeBox("db", "Dashboard", 80, 680),
      ...makeBox("err", "Error Message", 340, 680),
      makeArrow("e1", "u", "lp"),
      makeArrow("e2", "lp", "as"),
      makeArrow("e3", "as", "vc"),
      makeArrow("e4", "vc", "db"),
      makeArrow("e5", "vc", "err"),
      makeArrow("e6", "err", "lp"),
    ]);

    const snapshotEdges = () =>
      h
        .getElements()
        .filter((e) => e.type === "arrow")
        .map((e) => ({
          id: e.id,
          x: e.x,
          y: e.y,
          points: (e as unknown as { points: number[][] }).points,
        }));

    // Intent classification never routes edits to CREATE_DIAGRAM
    expect(classifyPromptIntent("Rename Login Page to Sign In.")).toBe("EDIT_COMMAND");
    expect(classifyPromptIntent("Change the Dashboard node to a green success style.")).toBe("EDIT_COMMAND");
    expect(classifyPromptIntent("Move Error Message to the right")).toBe("EDIT_COMMAND");
    expect(
      classifyPromptIntent("Add Rate Limiter between Authentication Service and Validate Credentials."),
    ).toBe("EDIT_COMMAND");

    // A. Rename Login Page -> Sign In (only label changes; every ID, edge, position, style, ownership identical)
    const snapshotFullGraph = () =>
      h.getElements().map((e) => ({
        id: e.id,
        type: e.type,
        x: e.x,
        y: e.y,
        width: e.width,
        height: e.height,
        backgroundColor: e.backgroundColor,
        strokeColor: e.strokeColor,
        groupIds: e.groupIds,
        points: (e as unknown as { points?: number[][] }).points,
        startBinding: (e as unknown as { startBinding?: unknown }).startBinding,
        endBinding: (e as unknown as { endBinding?: unknown }).endBinding,
        text: (e as unknown as { text?: string }).text,
      }));
    const beforeGraph = snapshotFullGraph();
    const edgesBeforeRename = snapshotEdges();
    const arrowRefsBefore = h.getElements().filter((e) => e.type === "arrow");
    const lpBefore = h.getElements().find((e) => e.id === "lp")!;
    expect(parseDeterministicCommand("rename login page as signin page", false)).toEqual({
      type: "rename_node",
      target: { kind: "by_name", name: "login page" },
      newLabel: "signin page",
    });
    const renameCmd = parseDeterministicCommand("Rename Login Page to Sign In.", false);
    expect(renameCmd).toEqual({
      type: "rename_node",
      target: { kind: "by_name", name: "Login Page" },
      newLabel: "Sign In",
    });
    const renameRes = await h.executor.execute(renameCmd!);
    expect(renameRes.status).toBe("executed");
    const afterGraph = snapshotFullGraph();
    expect(afterGraph.filter((e) => e.type === "arrow")).toHaveLength(6);
    for (let i = 0; i < beforeGraph.length; i++) {
      if (beforeGraph[i]!.id === "lp_txt") {
        expect(afterGraph[i]!.text).toBe("Sign In");
        expect({ ...afterGraph[i]!, text: beforeGraph[i]!.text }).toEqual(beforeGraph[i]!);
      } else {
        expect(afterGraph[i]).toEqual(beforeGraph[i]);
      }
    }
    const lpAfter = h.getElements().find((e) => e.id === "lp")!;
    expect(lpAfter).toBe(lpBefore);
    expect(lpAfter.x).toBe(lpBefore.x);
    expect(lpAfter.y).toBe(lpBefore.y);
    expect((h.getElements().find((e) => e.id === "lp_txt") as unknown as { text: string }).text).toBe(
      "Sign In",
    );
    expect(snapshotEdges()).toEqual(edgesBeforeRename);
    h.getElements()
      .filter((e) => e.type === "arrow")
      .forEach((arr, idx) => {
        expect(arr).toBe(arrowRefsBefore[idx]);
      });

    // B. Change Dashboard to green success styling (both short and multi-sentence; only Dashboard fill changes)
    const beforeStyleGraph = snapshotFullGraph();
    const longStylePrompt =
      "Change the Dashboard node to a green success style. Only update its background fill to #E5F1EC. Do not change its label, position, dimensions, connectors, or any other canvas object. Do not regenerate the diagram.";
    expect(classifyPromptIntent(longStylePrompt)).toBe("EDIT_COMMAND");
    expect(classifyPromptIntent("Change Dashboard to green.")).toBe("EDIT_COMMAND");
    const styleCmd = parseDeterministicCommand(longStylePrompt, false);
    expect(styleCmd).toEqual({
      type: "style_elements",
      target: { kind: "by_name", name: "Dashboard" },
      fill: "#E5F1EC",
    });
    const styleRes = await h.executor.execute(styleCmd!);
    expect(styleRes.status).toBe("executed");
    const afterStyleGraph = snapshotFullGraph();
    expect(afterStyleGraph.filter((e) => e.type === "arrow")).toHaveLength(6);
    for (let i = 0; i < beforeStyleGraph.length; i++) {
      if (beforeStyleGraph[i]!.id === "db") {
        expect(afterStyleGraph[i]!.backgroundColor).toBe("#E5F1EC");
        expect({ ...afterStyleGraph[i]!, backgroundColor: beforeStyleGraph[i]!.backgroundColor }).toEqual(
          beforeStyleGraph[i]!,
        );
      } else if (beforeStyleGraph[i]!.id === "lp_txt") {
        // Already renamed in step A
        expect(afterStyleGraph[i]!.text).toBe("Sign In");
      } else {
        expect(afterStyleGraph[i]).toEqual(beforeStyleGraph[i]);
      }
    }
    expect(snapshotEdges()).toEqual(edgesBeforeRename);

    // C. Move Error Message (updates Error Message + attached arrows e5/e6, leaves e1-e4 untouched)
    const moveCmd = parseDeterministicCommand("Move Error Message to the right", false);
    const moveRes = await h.executor.execute(moveCmd!);
    expect(moveRes.status).toBe("executed");
    expect(h.getElements().find((e) => e.id === "err")!.x).toBe(420);
    expect(h.getElements().find((e) => e.id === "e1")!.x).toBe(edgesBeforeRename[0]!.x);

    // D. Add Rate Limiter between Authentication Service and Validate Credentials
    const insertCmd = parseDeterministicCommand(
      "Add Rate Limiter between Authentication Service and Validate Credentials.",
      false,
    );
    expect(insertCmd?.type).toBe("insert_node_between");
    const insertRes = await h.executor.execute(insertCmd!);
    expect(insertRes.status).toBe("executed");
    expect(h.getElements().some((e) => e.id === "e3")).toBe(false); // direct arrow replaced
    const rlNode = h
      .getElements()
      .find((e) => e.type === "text" && (e as unknown as { text: string }).text === "Rate Limiter");
    expect(rlNode).toBeDefined();
    expect(h.getElements().filter((e) => e.type === "arrow")).toHaveLength(7);

    // E. Undo & redo exact restoration
    await h.executor.execute({ type: "undo" });
    expect(h.getElements().some((e) => e.id === "e3")).toBe(true);
    expect(h.getElements().filter((e) => e.type === "arrow")).toHaveLength(6);

    await h.executor.execute({ type: "redo" });
    expect(h.getElements().some((e) => e.id === "e3")).toBe(false);
    expect(h.getElements().filter((e) => e.type === "arrow")).toHaveLength(7);

    // F. Delete Rate Limiter (removes node + its 2 edges without damaging unrelated nodes)
    const delCmd = parseDeterministicCommand("Delete the Rate Limiter node", false);
    const delRes = await h.executor.execute(delCmd!);
    expect(delRes.status).toBe("executed");
    expect(h.getElements().filter((e) => e.type === "arrow")).toHaveLength(5);
    expect(h.getElements().some((e) => e.id === "as")).toBe(true);
    expect(h.getElements().some((e) => e.id === "vc")).toBe(true);
  });

  it("preserves unrelated diagrams during rename, style, insert, delete, undo/redo, and bulk delete guard", async () => {
    const authEls = [
      ...makeBox("a_lp", "Login Page", 100, 100, 160, 64, ["diag_auth"]),
      ...makeBox("a_as", "Auth Service", 100, 240, 160, 64, ["diag_auth"]),
      makeArrow("a_e1", "a_lp", "a_as"),
    ];
    const orderEls = [
      ...makeBox("o_1", "Customer", 500, 100, 160, 64, ["diag_order"]),
      ...makeBox("o_2", "Place Order", 500, 220, 160, 64, ["diag_order"]),
      ...makeBox("o_3", "Payment", 500, 340, 160, 64, ["diag_order"]),
      ...makeBox("o_4", "Confirm", 500, 460, 160, 64, ["diag_order"]),
      makeArrow("o_e1", "o_1", "o_2"),
    ];
    const h = createHarness([...authEls, ...orderEls]);
    const orderBaseline = JSON.stringify(
      h.getElements().filter((e) => e.id.startsWith("o_")),
    );

    await h.executor.execute({
      type: "rename_node",
      target: { kind: "by_ids", ids: ["a_lp"] },
      newLabel: "Sign In",
    });
    await h.executor.execute({
      type: "style_elements",
      target: { kind: "by_ids", ids: ["a_as"] },
      fill: "#E5F1EC",
    });
    await h.executor.execute({
      type: "insert_node_between",
      label: "Rate Limiter",
      from: { kind: "by_ids", ids: ["a_lp"] },
      to: { kind: "by_ids", ids: ["a_as"] },
    });
    await h.executor.execute({
      type: "delete_elements",
      target: { kind: "by_name", name: "Rate Limiter" },
    });
    await h.executor.execute({ type: "undo" });
    await h.executor.execute({ type: "redo" });

    // Unrelated Order diagram remained byte-for-byte identical throughout all operations
    expect(JSON.stringify(h.getElements().filter((e) => e.id.startsWith("o_")))).toBe(
      orderBaseline,
    );

    // Deleting 4+ shape nodes requires explicit confirmation
    const bulkDel = await h.executor.execute({
      type: "delete_elements",
      target: { kind: "by_group", groupId: "diag_order" },
    });
    expect(bulkDel.status).toBe("needs_confirmation");
    expect(h.getElements().filter((e) => e.id.startsWith("o_"))).toHaveLength(9);
  });

  it("updates opacity (100%, 75%, 50%, 25%, restore 100%) on named node + bound text even when 23 diagram elements are selected", async () => {
    const authEls = [
      ...makeBox("u", "User", 100, 60, 140, 56, ["diag_auth"]),
      ...makeBox("lp", "Login Page", 100, 160, 160, 60, ["diag_auth"]),
      ...makeBox("as", "Authentication Service", 80, 270, 200, 60, ["diag_auth"]),
      ...makeBox("vc", "Validate Credentials", 90, 380, 180, 72, ["diag_auth"]),
      ...makeBox("db", "Dashboard", 20, 520, 150, 60, ["diag_auth"]),
      ...makeBox("err", "Error Message", 210, 520, 160, 60, ["diag_auth"]),
      makeArrow("e1", "u", "lp"),
      makeArrow("e2", "lp", "as"),
      makeArrow("e3", "as", "vc"),
      makeArrow("e4", "vc", "db"),
      makeArrow("e5", "vc", "err"),
      makeArrow("e6", "err", "lp"),
    ];
    // Mark Error Message with distinct fill & stroke to ensure they are preserved
    const styledAuthEls = authEls.map((el) =>
      el.id === "err"
        ? ({ ...el, backgroundColor: "#FCE8E6", strokeColor: "#C5221F", opacity: 100 } as typeof el)
        : ({ ...el, opacity: 100 } as typeof el),
    );
    // Select ALL elements (simulating 23 selected objects on canvas)
    const allSelected = Object.fromEntries(styledAuthEls.map((e) => [e.id, true]));
    const h = createHarness(styledAuthEls, allSelected);

    const otherBaseline = () =>
      JSON.stringify(h.getElements().filter((e) => e.id !== "err" && e.id !== "err_txt"));
    const initialOther = otherBaseline();

    const cases: Array<{ prompt: string; expected: number }> = [
      { prompt: "Make Error Message 100% opacity", expected: 100 },
      { prompt: "Make Error Message 75% opacity", expected: 75 },
      { prompt: "Make Error Message 50% opacity", expected: 50 },
      { prompt: "Change the opacity of Error Message to 25%", expected: 25 },
      { prompt: "Restore Error Message opacity to 100%", expected: 100 },
    ];

    for (const { prompt, expected } of cases) {
      const cmd = parseDeterministicCommand(prompt, true);
      expect(cmd).not.toBeNull();
      expect(cmd?.type).toBe("style_elements");
      const res = await h.executor.execute(cmd!);
      expect(res.status).toBe("executed");
      expect(res.affectedIds).toEqual(["err"]);

      const errShape = h.getElements().find((e) => e.id === "err");
      const errText = h.getElements().find((e) => e.id === "err_txt");
      expect(errShape?.opacity).toBe(expected);
      expect(errText?.opacity).toBe(expected);
      // Preserve fill, stroke, and geometry
      expect(errShape?.backgroundColor).toBe("#FCE8E6");
      expect(errShape?.strokeColor).toBe("#C5221F");
      expect(errShape?.x).toBe(210);
      expect(errShape?.y).toBe(520);
      // All other diagram objects remain byte-for-byte untouched
      expect(otherBaseline()).toBe(initialOther);
    }

    // Also normalize fractional 0..1 opacity if provided by an LLM
    const fracRes = await h.executor.execute({
      type: "style_elements",
      target: { kind: "by_name", name: "Error Message" },
      opacity: 0.5,
    });
    expect(fracRes.status).toBe("executed");
    expect(h.getElements().find((e) => e.id === "err")?.opacity).toBe(50);
    expect(h.getElements().find((e) => e.id === "err_txt")?.opacity).toBe(50);
  });

  it("resolves all Authentication Flow nodes (including wrapped Validate\\nCredentials diamond) across selection states and multiple diagrams", async () => {
    const authEls = [
      ...makeBox("u", "User", 100, 60, 140, 56, ["diag_auth"]),
      ...makeBox("lp", "Login Page", 100, 160, 160, 60, ["diag_auth"]),
      ...makeBox("as", "Authentication Service", 80, 270, 200, 60, ["diag_auth"]),
      // Simulate Excalidraw's wrapped diamond label ("Validate\nCredentials")
      {
        ...makeBox("vc", "Validate\nCredentials", 90, 380, 180, 72, ["diag_auth"])[0],
        type: "diamond" as const,
      },
      makeBox("vc", "Validate\nCredentials", 90, 380, 180, 72, ["diag_auth"])[1],
      ...makeBox("db", "Dashboard", 20, 520, 150, 60, ["diag_auth"]),
      ...makeBox("err", "Error Message", 210, 520, 160, 60, ["diag_auth"]),
      makeArrow("e1", "u", "lp"),
      makeArrow("e2", "lp", "as"),
      makeArrow("e3", "as", "vc"),
      makeArrow("e4", "vc", "db"),
      makeArrow("e5", "vc", "err"),
      makeArrow("e6", "err", "lp"),
    ];

    const expectedIds: Array<[string, string]> = [
      ["User", "u"],
      ["Login Page", "lp"],
      ["Authentication Service", "as"],
      ["Validate Credentials", "vc"],
      ["  validate   credentials ", "vc"],
      ["Dashboard", "db"],
      ["Error Message", "err"],
    ];

    // 1. Entire diagram selected, 2. Individual node selected, 3. Nothing selected
    const selectionStates: Array<Record<string, boolean>> = [
      Object.fromEntries(authEls.map((e) => [e.id, true])),
      { db: true },
      {},
    ];

    for (const sel of selectionStates) {
      const h = createHarness(authEls, sel);
      for (const [label, expectedId] of expectedIds) {
        const cmd = parseDeterministicCommand(`Make ${label} 50% opacity`, Object.keys(sel).length > 0);
        expect(cmd?.type).toBe("style_elements");
        const res = await h.executor.execute(cmd!);
        expect(res.status).toBe("executed");
        expect(res.affectedIds).toEqual([expectedId]);
      }
      // All 6 connectors remain untouched
      expect(h.getElements().filter((e) => e.type === "arrow")).toHaveLength(6);
    }

    // Explicit named commands with entire diagram selected
    const fullSel = Object.fromEntries(authEls.map((e) => [e.id, true]));
    const hGroup = createHarness(authEls, fullSel);
    for (const prompt of [
      "Make Validate Credentials 50% opacity",
      "Change fill of Dashboard to blue",
      "Change border of Error Message to red",
      "Rename Login Page to Sign In",
    ]) {
      const cmd = parseDeterministicCommand(prompt, true);
      expect(cmd).not.toBeNull();
      const res = await hGroup.executor.execute(cmd!);
      expect(res.status).toBe("executed");
    }
    expect(hGroup.getElements().find((e) => e.id === "vc")?.opacity).toBe(50);
    expect(hGroup.getElements().find((e) => e.id === "vc_txt")?.opacity).toBe(50);
    expect(hGroup.getElements().find((e) => e.id === "db")?.backgroundColor).toBe("#E6EEF5");
    expect(hGroup.getElements().find((e) => e.id === "err")?.strokeColor).toBe("#C94F36");
    expect((hGroup.getElements().find((e) => e.id === "lp_txt") as unknown as { text: string }).text).toBe(
      "Sign In",
    );
    expect(hGroup.getElements().filter((e) => e.type === "arrow")).toHaveLength(6);

    // 4. Multiple diagram groups on the same canvas
    const secondDiag = [
      ...makeBox("vc2", "Validate\nCredentials", 600, 380, 180, 72, ["diag_other"]),
    ];
    // With diag_auth selected, resolves cleanly to "vc"
    const hMultiScoped = createHarness([...authEls, ...secondDiag], fullSel);
    const scopedRes = await hMultiScoped.executor.execute(
      parseDeterministicCommand("Make Validate Credentials 50% opacity", true)!,
    );
    expect(scopedRes.status).toBe("executed");
    expect(scopedRes.affectedIds).toEqual(["vc"]);
    expect(hMultiScoped.getElements().find((e) => e.id === "vc2")?.opacity).toBe(100);

    // With nothing selected across two diagrams with identical names, asks user to clarify
    const hMultiAmbig = createHarness([...authEls, ...secondDiag], {});
    const ambigRes = await hMultiAmbig.executor.execute(
      parseDeterministicCommand("Make Validate Credentials 50% opacity", false)!,
    );
    expect(ambigRes.status).toBe("ambiguous");
  });
});
