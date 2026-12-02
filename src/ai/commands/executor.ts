import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { computeBoundaryOrthogonalRoute, layoutAndRouteWithElk } from "../elk-layout";
import type { AIEdge, AINode } from "../schema";
import { canvasCommandSchema, type CanvasCommand, type TargetQuery } from "./schema";
import { getElementDisplayLabel, resolveTarget } from "./target-resolver";

export interface CanvasSceneAdapter {
  getElements: () => readonly ExcalidrawElement[];
  getSelectedIds: () => Record<string, boolean>;
  updateScene: (next: {
    elements: ExcalidrawElement[];
    selectedIds?: Record<string, boolean>;
    captureUpdate?: "IMMEDIATELY" | "EVENTUALLY" | "NEVER";
  }) => void;
  undo?: () => boolean | void;
  redo?: () => boolean | void;
  getLastAiElementIds?: () => string[];
  clearLastAiElementIds?: () => void;
  onExpandSection?: (targetIds: string[], prompt?: string) => Promise<void> | void;
}

export interface CommandExecutionResult {
  status: "executed" | "needs_confirmation" | "ambiguous" | "not_found" | "error";
  commandType?: CanvasCommand["type"];
  message: string;
  affectedIds?: string[];
  canUndo?: boolean;
  pendingCommand?: CanvasCommand;
  candidates?: Array<{ id: string; label: string; type: string }>;
  error?: string;
}

interface SceneSnapshot {
  elements: ExcalidrawElement[];
  selectedIds: Record<string, boolean>;
  label: string;
}

function makeCmdId(prefix: string): string {
  return `cmd_${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function cloneElement(el: ExcalidrawElement): ExcalidrawElement {
  return {
    ...el,
    groupIds: el.groupIds ? [...el.groupIds] : [],
    boundElements: el.boundElements ? el.boundElements.map((b) => ({ ...b })) : null,
  } as ExcalidrawElement;
}

function cloneElements(elements: readonly ExcalidrawElement[]): ExcalidrawElement[] {
  return elements.map(cloneElement);
}

function bumpVersion(el: ExcalidrawElement): ExcalidrawElement {
  return {
    ...el,
    version: (el.version ?? 1) + 1,
    versionNonce: Math.floor(Math.random() * 2_000_000_000),
    updated: Date.now(),
  } as ExcalidrawElement;
}

function baseShapeProps(
  id: string,
  type: "rectangle" | "ellipse" | "diamond" | "text" | "arrow",
  x: number,
  y: number,
  width: number,
  height: number,
) {
  return {
    id,
    type,
    x,
    y,
    width,
    height,
    angle: 0,
    strokeColor: "#1f1d1a",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [] as string[],
    frameId: null,
    index: null,
    roundness: type === "text" ? null : { type: 3 },
    seed: Math.floor(Math.random() * 2_000_000_000),
    version: 1,
    versionNonce: Math.floor(Math.random() * 2_000_000_000),
    isDeleted: false,
    boundElements: [] as Array<{ id: string; type: "arrow" | "text" }>,
    updated: Date.now(),
    link: null,
    locked: false,
  };
}

function createBoundTextElement(
  containerId: string,
  text: string,
  containerX: number,
  containerY: number,
  containerW: number,
  containerH: number,
  fontFamily = 1,
): ExcalidrawElement {
  const lines = text.split("\n");
  const maxChars = Math.max(...lines.map((l) => l.length), 1);
  const textW = Math.min(containerW - 16, Math.max(40, maxChars * 9.5));
  const textH = Math.max(22, lines.length * 22);
  return {
    ...baseShapeProps(
      makeCmdId("txt"),
      "text",
      containerX + (containerW - textW) / 2,
      containerY + (containerH - textH) / 2,
      textW,
      textH,
    ),
    roundness: null,
    text,
    originalText: text,
    fontSize: 16,
    fontFamily,
    textAlign: "center",
    verticalAlign: "middle",
    containerId,
    lineHeight: 1.25,
    autoResize: true,
  } as unknown as ExcalidrawElement;
}

function collectBoundTextIds(
  targetIds: Set<string>,
  elements: readonly ExcalidrawElement[],
): Set<string> {
  const result = new Set<string>(targetIds);
  for (const el of elements) {
    if (el.isDeleted) continue;
    if (el.type === "text") {
      const containerId = (el as { containerId?: string | null }).containerId;
      if (containerId && targetIds.has(containerId)) {
        result.add(el.id);
      }
    }
  }
  return result;
}

function isShapeNode(el: ExcalidrawElement): boolean {
  return (
    !el.isDeleted &&
    (el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond")
  );
}

export class CanvasCommandExecutor {
  private readonly adapter: CanvasSceneAdapter;
  private readonly undoStack: SceneSnapshot[] = [];
  private readonly redoStack: SceneSnapshot[] = [];
  private readonly maxHistory = 40;

  constructor(adapter: CanvasSceneAdapter) {
    this.adapter = adapter;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  private pushUndoSnapshot(snapshot: SceneSnapshot): void {
    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
  }

  private resolveOrFail(
    query: TargetQuery,
    elements: readonly ExcalidrawElement[],
    selectedIds: Record<string, boolean>,
  ): { ids: string[] } | { errorResult: CommandExecutionResult } {
    const res = resolveTarget(query, elements, selectedIds);
    if (res.status === "resolved") {
      return { ids: res.elements.map((e) => e.id) };
    }
    if (res.status === "ambiguous") {
      // If user has an active diagram selected, scope ambiguous matches to that diagram
      const selectedGroups = new Set<string>();
      const selectedDiagrams = new Set<string>();
      for (const el of elements) {
        if (!selectedIds[el.id]) continue;
        if (el.groupIds?.length) {
          for (const g of el.groupIds) selectedGroups.add(g);
        }
        const did = (el.customData as { diagramId?: string } | undefined)?.diagramId;
        if (did) selectedDiagrams.add(did);
      }
      if (selectedGroups.size > 0 || selectedDiagrams.size > 0) {
        const scoped = res.candidates.filter((c) => {
          const el = elements.find((e) => e.id === c.id);
          if (!el) return false;
          const did = (el.customData as { diagramId?: string } | undefined)?.diagramId;
          return (
            (did ? selectedDiagrams.has(did) : false) ||
            Boolean(el.groupIds?.some((g) => selectedGroups.has(g)))
          );
        });
        if (scoped.length === 1) {
          return { ids: [scoped[0]!.id] };
        }
      }

      return {
        errorResult: {
          status: "ambiguous",
          message: `Multiple matches for "${res.queryLabel}". Which one did you mean?`,
          candidates: res.candidates.map((c) => ({
            id: c.id,
            label: c.label,
            type: c.type,
          })),
        },
      };
    }
    return {
      errorResult: {
        status: "not_found",
        message: `No matching object found for "${res.queryLabel}".`,
      },
    };
  }

  async execute(rawCommand: unknown): Promise<CommandExecutionResult> {
    const parsed = canvasCommandSchema.safeParse(rawCommand);
    if (!parsed.success) {
      return {
        status: "error",
        message: "Invalid canvas command.",
        error: parsed.error.issues[0]?.message ?? "Schema validation failed",
      };
    }

    const command = parsed.data;
    const liveElements = [...this.adapter.getElements()];
    const prevElements = cloneElements(liveElements);
    const prevSelectedIds = { ...this.adapter.getSelectedIds() };

    // History commands do not push new undo snapshots onto undoStack
    if (command.type === "undo" || command.type === "restore_previous") {
      const snap = this.undoStack.pop();
      if (snap) {
        this.redoStack.push({
          elements: prevElements,
          selectedIds: prevSelectedIds,
          label: snap.label,
        });
        this.adapter.updateScene({
          elements: cloneElements(snap.elements),
          selectedIds: { ...snap.selectedIds },
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          commandType: command.type,
          message: `Undid: ${snap.label}`,
          canUndo: this.canUndo,
        };
      }
      const delegated = this.adapter.undo?.();
      if (delegated) {
        return {
          status: "executed",
          commandType: command.type,
          message: "Undid last action.",
          canUndo: this.canUndo,
        };
      }
      return {
        status: "not_found",
        commandType: command.type,
        message: "Nothing to undo.",
        canUndo: false,
      };
    }

    if (command.type === "redo") {
      const snap = this.redoStack.pop();
      if (snap) {
        this.undoStack.push({
          elements: prevElements,
          selectedIds: prevSelectedIds,
          label: snap.label,
        });
        this.adapter.updateScene({
          elements: cloneElements(snap.elements),
          selectedIds: { ...snap.selectedIds },
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          commandType: "redo",
          message: `Redid: ${snap.label}`,
          canUndo: this.canUndo,
        };
      }
      const delegated = this.adapter.redo?.();
      if (delegated) {
        return {
          status: "executed",
          commandType: "redo",
          message: "Redid action.",
          canUndo: this.canUndo,
        };
      }
      return {
        status: "not_found",
        commandType: "redo",
        message: "Nothing to redo.",
        canUndo: this.canUndo,
      };
    }

    try {
      const outcome = await this.executeMutating(command, liveElements, prevSelectedIds);
      if (outcome.status === "executed") {
        this.pushUndoSnapshot({
          elements: prevElements,
          selectedIds: prevSelectedIds,
          label: outcome.message,
        });
        return {
          ...outcome,
          commandType: command.type,
          canUndo: this.canUndo,
        };
      }
      return {
        ...outcome,
        commandType: command.type,
        canUndo: this.canUndo,
      };
    } catch (err) {
      // Roll back to exact pre-command state on any failure
      this.adapter.updateScene({
        elements: prevElements,
        selectedIds: prevSelectedIds,
        captureUpdate: "NEVER",
      });
      return {
        status: "error",
        commandType: command.type,
        message: "Command failed and was rolled back.",
        error: err instanceof Error ? err.message : String(err),
        canUndo: this.canUndo,
      };
    }
  }

  private async executeMutating(
    command: CanvasCommand,
    elements: ExcalidrawElement[],
    selectedIds: Record<string, boolean>,
  ): Promise<CommandExecutionResult> {
    switch (command.type) {
      case "undo_last_ai": {
        const trackedIds = this.adapter.getLastAiElementIds?.() ?? [];
        const targetSet = new Set(trackedIds);
        if (targetSet.size === 0) {
          for (const el of elements) {
            if (!el.isDeleted && el.id.startsWith("ai_")) {
              targetSet.add(el.id);
            }
          }
        }
        if (targetSet.size === 0) {
          return { status: "not_found", message: "No AI-generated diagram found to undo." };
        }
        const next = elements.filter((el) => !targetSet.has(el.id));
        this.adapter.clearLastAiElementIds?.();
        this.adapter.updateScene({
          elements: next,
          selectedIds: {},
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Removed ${targetSet.size} AI-generated element(s).`,
          affectedIds: [...targetSet],
        };
      }

      case "clear_canvas": {
        const activeCount = elements.filter((e) => !e.isDeleted).length;
        if (activeCount === 0) {
          return { status: "not_found", message: "Canvas is already empty." };
        }
        if (!command.confirmed) {
          return {
            status: "needs_confirmation",
            message: `Clear the entire canvas? This removes all ${activeCount} object(s).`,
            pendingCommand: { type: "clear_canvas", confirmed: true },
          };
        }
        this.adapter.updateScene({
          elements: [],
          selectedIds: {},
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Cleared ${activeCount} object(s) from canvas.`,
        };
      }

      case "delete_connectors": {
        const connectorIds = new Set(
          elements
            .filter((e) => !e.isDeleted && (e.type === "arrow" || e.type === "line"))
            .map((e) => e.id),
        );
        if (connectorIds.size === 0) {
          return { status: "not_found", message: "No connectors found on the canvas." };
        }
        const toRemove = collectBoundTextIds(connectorIds, elements);
        const next = elements
          .filter((e) => !toRemove.has(e.id))
          .map((e) => {
            if (!e.boundElements?.length) return e;
            return bumpVersion({
              ...e,
              boundElements: e.boundElements.filter((b) => !toRemove.has(b.id)),
            } as ExcalidrawElement);
          });
        this.adapter.updateScene({
          elements: next,
          selectedIds: {},
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Removed ${connectorIds.size} connector(s).`,
          affectedIds: [...connectorIds],
        };
      }

      case "delete_group": {
        const resolved = this.resolveOrFail(command.target, elements, selectedIds);
        if ("errorResult" in resolved) return resolved.errorResult;
        const groupIds = new Set<string>();
        for (const id of resolved.ids) {
          const el = elements.find((e) => e.id === id);
          for (const g of el?.groupIds ?? []) groupIds.add(g);
        }
        const removeIds = new Set(resolved.ids);
        if (groupIds.size > 0) {
          for (const el of elements) {
            if (!el.isDeleted && el.groupIds?.some((g) => groupIds.has(g))) {
              removeIds.add(el.id);
            }
          }
        }
        if (!command.confirmed) {
          return {
            status: "needs_confirmation",
            message: `Delete this group (${removeIds.size} object(s))?`,
            pendingCommand: { ...command, confirmed: true },
          };
        }
        const allRemove = collectBoundTextIds(removeIds, elements);
        const next = elements.filter((e) => !allRemove.has(e.id));
        this.adapter.updateScene({
          elements: next,
          selectedIds: {},
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Deleted group (${removeIds.size} object(s)).`,
          affectedIds: [...removeIds],
        };
      }

      case "delete_elements": {
        const resolved = this.resolveOrFail(command.target, elements, selectedIds);
        if ("errorResult" in resolved) return resolved.errorResult;
        const resolvedShapes = resolved.ids.filter((id) => {
          const el = elements.find((e) => e.id === id);
          return el && isShapeNode(el);
        });
        if (!command.confirmed && (command.target.kind === "all" || resolvedShapes.length >= 4)) {
          return {
            status: "needs_confirmation",
            message: `Delete ${resolved.ids.length} elements (an entire diagram/section)?`,
            pendingCommand: { ...command, confirmed: true },
          };
        }
        const removeSet = collectBoundTextIds(new Set(resolved.ids), elements);

        const extraArrows: ExcalidrawElement[] = [];
        const removedArrowIds = new Set<string>();

        // Optionally reconnect 1-in -> 1-out chains when deleting an intermediate node
        if (command.reconnectEdges) {
          for (const nodeId of resolved.ids) {
            const incoming = elements.filter(
              (e) =>
                !e.isDeleted &&
                e.type === "arrow" &&
                (e as { endBinding?: { elementId: string } | null }).endBinding?.elementId === nodeId,
            );
            const outgoing = elements.filter(
              (e) =>
                !e.isDeleted &&
                e.type === "arrow" &&
                (e as { startBinding?: { elementId: string } | null }).startBinding?.elementId === nodeId,
            );
            if (incoming.length === 1 && outgoing.length === 1) {
              const fromId = (incoming[0] as { startBinding?: { elementId: string } | null }).startBinding?.elementId;
              const toId = (outgoing[0] as { endBinding?: { elementId: string } | null }).endBinding?.elementId;
              const fromEl = elements.find((e) => e.id === fromId);
              const toEl = elements.find((e) => e.id === toId);
              if (fromEl && toEl && !removeSet.has(fromEl.id) && !removeSet.has(toEl.id)) {
                extraArrows.push(this.buildArrowElement(fromEl, toEl));
              }
            }
          }
        }

        for (const el of elements) {
          if (!el.isDeleted && el.type === "arrow") {
            const sb = (el as { startBinding?: { elementId: string } | null }).startBinding?.elementId;
            const eb = (el as { endBinding?: { elementId: string } | null }).endBinding?.elementId;
            if ((sb && removeSet.has(sb)) || (eb && removeSet.has(eb))) {
              removedArrowIds.add(el.id);
              removeSet.add(el.id);
            }
          }
        }

        const fullRemove = collectBoundTextIds(removeSet, elements);
        const next = elements
          .filter((e) => !fullRemove.has(e.id))
          .map((e) => {
            if (!e.boundElements?.some((b) => fullRemove.has(b.id))) return e;
            return bumpVersion({
              ...e,
              boundElements: e.boundElements.filter((b) => !fullRemove.has(b.id)),
            } as ExcalidrawElement);
          });

        for (const arrow of extraArrows) {
          next.push(arrow);
        }

        this.adapter.updateScene({
          elements: next,
          selectedIds: {},
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Deleted ${resolved.ids.length} element(s).`,
          affectedIds: resolved.ids,
        };
      }

      case "create_shape": {
        const active = elements.filter((e) => !e.isDeleted);
        const offset = active.length * 24;
        const x = 200 + (offset % 240);
        const y = 160 + (offset % 180);
        const width = 180;
        const height = command.shape === "diamond" ? 100 : 72;
        const id = makeCmdId(command.shape.slice(0, 4));
        const shapeEl = {
          ...baseShapeProps(id, command.shape, x, y, width, height),
          backgroundColor: command.fill ?? "#e6eef5",
          strokeColor: command.stroke ?? "#1f1d1a",
          boundElements: [] as Array<{ id: string; type: "arrow" | "text" }>,
        } as unknown as ExcalidrawElement;

        const created: ExcalidrawElement[] = [shapeEl];
        if (command.label) {
          const textEl = createBoundTextElement(id, command.label, x, y, width, height);
          (shapeEl.boundElements as Array<{ id: string; type: "arrow" | "text" }>).push({
            id: textEl.id,
            type: "text",
          });
          created.push(textEl);
        }

        this.adapter.updateScene({
          elements: [...elements, ...created],
          selectedIds: { [id]: true },
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Created ${command.shape}${command.label ? ` "${command.label}"` : ""}.`,
          affectedIds: [id],
        };
      }

      case "create_text": {
        const active = elements.filter((e) => !e.isDeleted);
        const x = 220 + ((active.length * 24) % 240);
        const y = 180 + ((active.length * 24) % 180);
        const id = makeCmdId("txt");
        const lines = command.text.split("\n");
        const width = Math.max(80, Math.max(...lines.map((l) => l.length), 1) * 10);
        const height = Math.max(24, lines.length * 24);
        const textEl = {
          ...baseShapeProps(id, "text", x, y, width, height),
          roundness: null,
          text: command.text,
          originalText: command.text,
          fontSize: 18,
          fontFamily: 1,
          textAlign: "left",
          verticalAlign: "top",
          containerId: null,
          lineHeight: 1.25,
          autoResize: true,
        } as unknown as ExcalidrawElement;

        this.adapter.updateScene({
          elements: [...elements, textEl],
          selectedIds: { [id]: true },
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Added text "${command.text.slice(0, 32)}".`,
          affectedIds: [id],
        };
      }

      case "create_connector": {
        const fromRes = this.resolveOrFail(command.from, elements, selectedIds);
        if ("errorResult" in fromRes) return fromRes.errorResult;
        const toRes = this.resolveOrFail(command.to, elements, selectedIds);
        if ("errorResult" in toRes) return toRes.errorResult;

        const fromEl = elements.find((e) => e.id === fromRes.ids[0]);
        const toEl = elements.find((e) => e.id === toRes.ids[0]);
        if (!fromEl || !toEl) {
          return { status: "not_found", message: "Could not find both connector endpoints." };
        }

        const arrow = this.buildArrowElement(fromEl, toEl);
        const added: ExcalidrawElement[] = [arrow];
        if (command.label) {
          const textEl = createBoundTextElement(
            arrow.id,
            command.label,
            arrow.x + arrow.width / 2 - 40,
            arrow.y + arrow.height / 2 - 12,
            80,
            24,
          );
          (arrow.boundElements as Array<{ id: string; type: "arrow" | "text" }>).push({
            id: textEl.id,
            type: "text",
          });
          added.push(textEl);
        }

        const next = elements.map((el) => {
          if (el.id === fromEl.id || el.id === toEl.id) {
            return bumpVersion({
              ...el,
              boundElements: [...(el.boundElements ?? []), { id: arrow.id, type: "arrow" as const }],
            } as ExcalidrawElement);
          }
          return el;
        });

        this.adapter.updateScene({
          elements: [...next, ...added],
          selectedIds: { [arrow.id]: true },
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Connected "${getElementDisplayLabel(fromEl, elements)}" to "${getElementDisplayLabel(toEl, elements)}".`,
          affectedIds: [arrow.id],
        };
      }

      case "duplicate_elements": {
        const resolved = this.resolveOrFail(command.target, elements, selectedIds);
        if ("errorResult" in resolved) return resolved.errorResult;
        const sourceSet = collectBoundTextIds(new Set(resolved.ids), elements);
        const idMap = new Map<string, string>();
        for (const id of sourceSet) {
          idMap.set(id, makeCmdId("dup"));
        }

        const clones: ExcalidrawElement[] = [];
        const newSelection: Record<string, boolean> = {};
        for (const el of elements) {
          if (!sourceSet.has(el.id)) continue;
          const newId = idMap.get(el.id)!;
          const copy = {
            ...cloneElement(el),
            id: newId,
            x: el.x + 36,
            y: el.y + 36,
            boundElements: (el.boundElements ?? [])
              .map((b) => (idMap.has(b.id) ? { ...b, id: idMap.get(b.id)! } : null))
              .filter(Boolean),
          } as ExcalidrawElement;
          const containerId = (el as { containerId?: string | null }).containerId;
          if (containerId && idMap.has(containerId)) {
            (copy as unknown as { containerId: string }).containerId = idMap.get(containerId)!;
          }
          clones.push(copy);
          if (resolved.ids.includes(el.id)) {
            newSelection[newId] = true;
          }
        }

        this.adapter.updateScene({
          elements: [...elements, ...clones],
          selectedIds: newSelection,
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Duplicated ${resolved.ids.length} element(s).`,
          affectedIds: Object.keys(newSelection),
        };
      }

      case "group_elements": {
        const resolved = this.resolveOrFail(command.target, elements, selectedIds);
        if ("errorResult" in resolved) return resolved.errorResult;
        if (resolved.ids.length < 2) {
          return { status: "not_found", message: "Select at least 2 elements to group." };
        }
        const groupId = makeCmdId("grp");
        const targetSet = collectBoundTextIds(new Set(resolved.ids), elements);
        const next = elements.map((el) => {
          if (!targetSet.has(el.id)) return el;
          return bumpVersion({
            ...el,
            groupIds: [...(el.groupIds ?? []), groupId],
          } as ExcalidrawElement);
        });
        this.adapter.updateScene({
          elements: next,
          selectedIds,
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Grouped ${resolved.ids.length} elements.`,
          affectedIds: resolved.ids,
        };
      }

      case "move_elements": {
        const resolved = this.resolveOrFail(command.target, elements, selectedIds);
        if ("errorResult" in resolved) return resolved.errorResult;
        const moveSet = collectBoundTextIds(new Set(resolved.ids), elements);
        const moved = elements.map((el) => {
          if (!moveSet.has(el.id)) return el;
          return bumpVersion({
            ...el,
            x: el.x + command.dx,
            y: el.y + command.dy,
          } as ExcalidrawElement);
        });

        // Update only arrows directly attached to moved nodes; leave unrelated connectors untouched
        const movedMap = new Map(moved.map((e) => [e.id, e]));
        const obstacles = moved.filter(isShapeNode);
        const next = moved.map((el) => {
          if (el.isDeleted || el.type !== "arrow") return el;
          const fromId = (el as { startBinding?: { elementId: string } | null }).startBinding?.elementId;
          const toId = (el as { endBinding?: { elementId: string } | null }).endBinding?.elementId;
          if (!fromId || !toId || (!moveSet.has(fromId) && !moveSet.has(toId))) {
            return el;
          }
          const fromEl = movedMap.get(fromId);
          const toEl = movedMap.get(toId);
          if (!fromEl || !toEl) return el;
          const pts = computeBoundaryOrthogonalRoute(fromEl, toEl, obstacles);
          const start = pts[0]!;
          const relPts = pts.map((p) => [Math.round(p.x - start.x), Math.round(p.y - start.y)] as [number, number]);
          const xs = relPts.map((p) => p[0]);
          const ys = relPts.map((p) => p[1]);
          return bumpVersion({
            ...el,
            x: start.x,
            y: start.y,
            width: Math.max(1, Math.max(...xs) - Math.min(...xs)),
            height: Math.max(1, Math.max(...ys) - Math.min(...ys)),
            points: relPts,
          } as ExcalidrawElement);
        });

        this.adapter.updateScene({
          elements: next,
          selectedIds,
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Moved ${resolved.ids.length} element(s).`,
          affectedIds: resolved.ids,
        };
      }

      case "insert_node_between": {
        const fromRes = this.resolveOrFail(command.from, elements, selectedIds);
        if ("errorResult" in fromRes) return fromRes.errorResult;
        const toRes = this.resolveOrFail(command.to, elements, selectedIds);
        if ("errorResult" in toRes) return toRes.errorResult;

        const fromEl = elements.find((e) => e.id === fromRes.ids[0]);
        const toEl = elements.find((e) => e.id === toRes.ids[0]);
        if (!fromEl || !toEl) {
          return { status: "not_found", message: "Could not locate both endpoints." };
        }

        const newId = makeCmdId("node");
        const w = Math.max(160, Math.min(240, command.label.length * 10 + 44));
        const h = 64;
        const midX = Math.round((fromEl.x + fromEl.width / 2 + toEl.x + toEl.width / 2) / 2 - w / 2);
        const midY = Math.round((fromEl.y + fromEl.height / 2 + toEl.y + toEl.height / 2) / 2 - h / 2);
        const groupIds = fromEl.groupIds ? [...fromEl.groupIds] : [];
        const diagramId = (fromEl.customData as { diagramId?: string } | undefined)?.diagramId;

        const newNode = {
          ...baseShapeProps(newId, command.shape ?? "rectangle", midX, midY, w, h),
          groupIds,
          customData: diagramId ? { diagramId } : undefined,
          backgroundColor: "#FFFFFF",
          strokeColor: "#B8B5AD",
          boundElements: [] as Array<{ id: string; type: "arrow" | "text" }>,
        } as unknown as ExcalidrawElement;

        const newText = {
          ...createBoundTextElement(newId, command.label, midX, midY, w, h),
          groupIds,
          customData: diagramId ? { diagramId } : undefined,
        } as unknown as ExcalidrawElement;
        (newNode.boundElements as Array<{ id: string; type: "arrow" | "text" }>).push({
          id: newText.id,
          type: "text",
        });

        // Remove any existing direct arrow between fromEl and toEl
        const removedArrowIds = new Set<string>();
        for (const el of elements) {
          if (el.isDeleted || el.type !== "arrow") continue;
          const sb = (el as { startBinding?: { elementId: string } | null }).startBinding?.elementId;
          const eb = (el as { endBinding?: { elementId: string } | null }).endBinding?.elementId;
          if (sb === fromEl.id && eb === toEl.id) {
            removedArrowIds.add(el.id);
          }
        }
        const removeWithLabels = collectBoundTextIds(removedArrowIds, elements);

        const arrow1 = {
          ...this.buildArrowElement(fromEl, newNode),
          groupIds,
          customData: diagramId ? { diagramId } : undefined,
        } as unknown as ExcalidrawElement;
        const arrow2 = {
          ...this.buildArrowElement(newNode, toEl),
          groupIds,
          customData: diagramId ? { diagramId } : undefined,
        } as unknown as ExcalidrawElement;

        (newNode.boundElements as Array<{ id: string; type: "arrow" | "text" }>).push(
          { id: arrow1.id, type: "arrow" },
          { id: arrow2.id, type: "arrow" },
        );

        const next = elements
          .filter((el) => !removeWithLabels.has(el.id))
          .map((el) => {
            if (el.id === fromEl.id) {
              return bumpVersion({
                ...el,
                boundElements: [
                  ...(el.boundElements ?? []).filter((b) => !removeWithLabels.has(b.id)),
                  { id: arrow1.id, type: "arrow" as const },
                ],
              } as ExcalidrawElement);
            }
            if (el.id === toEl.id) {
              return bumpVersion({
                ...el,
                boundElements: [
                  ...(el.boundElements ?? []).filter((b) => !removeWithLabels.has(b.id)),
                  { id: arrow2.id, type: "arrow" as const },
                ],
              } as ExcalidrawElement);
            }
            return el;
          });

        this.adapter.updateScene({
          elements: [...next, newNode, newText, arrow1, arrow2],
          selectedIds: { [newId]: true },
          captureUpdate: "IMMEDIATELY",
        });

        return {
          status: "executed",
          message: `Added "${command.label}" between "${getElementDisplayLabel(fromEl, elements)}" and "${getElementDisplayLabel(toEl, elements)}".`,
          affectedIds: [newId, arrow1.id, arrow2.id],
        };
      }

      case "resize_elements": {
        const resolved = this.resolveOrFail(command.target, elements, selectedIds);
        if ("errorResult" in resolved) return resolved.errorResult;
        const targets = elements.filter((e) => resolved.ids.includes(e.id));
        const targetW = command.width ?? (command.matchUniform ? targets[0]?.width ?? 176 : undefined);
        const targetH = command.height ?? (command.matchUniform ? targets[0]?.height ?? 68 : undefined);
        const targetSet = new Set(resolved.ids);

        const updatedContainers = new Map<string, ExcalidrawElement>();
        const next = elements.map((el) => {
          if (!targetSet.has(el.id)) return el;
          const updated = bumpVersion({
            ...el,
            width: targetW ?? el.width,
            height: targetH ?? el.height,
          } as ExcalidrawElement);
          updatedContainers.set(el.id, updated);
          return updated;
        });

        // Re-center bound text inside resized containers
        const finalElements = next.map((el) => {
          if (el.type !== "text") return el;
          const cid = (el as { containerId?: string | null }).containerId;
          const container = cid ? updatedContainers.get(cid) : undefined;
          if (!container) return el;
          return bumpVersion({
            ...el,
            x: container.x + (container.width - el.width) / 2,
            y: container.y + (container.height - el.height) / 2,
          } as ExcalidrawElement);
        });

        this.adapter.updateScene({
          elements: finalElements,
          selectedIds,
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Resized ${resolved.ids.length} element(s).`,
          affectedIds: resolved.ids,
        };
      }

      case "rotate_elements": {
        const resolved = this.resolveOrFail(command.target, elements, selectedIds);
        if ("errorResult" in resolved) return resolved.errorResult;
        const deltaRad = (command.angleDeg * Math.PI) / 180;
        const targetSet = new Set(resolved.ids);
        const next = elements.map((el) => {
          if (!targetSet.has(el.id)) return el;
          return bumpVersion({
            ...el,
            angle: (el.angle ?? 0) + deltaRad,
          } as ExcalidrawElement);
        });
        this.adapter.updateScene({
          elements: next,
          selectedIds,
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Rotated ${resolved.ids.length} element(s) by ${command.angleDeg}°.`,
          affectedIds: resolved.ids,
        };
      }

      case "style_elements": {
        const resolved = this.resolveOrFail(command.target, elements, selectedIds);
        if ("errorResult" in resolved) return resolved.errorResult;
        const targetSet = collectBoundTextIds(new Set(resolved.ids), elements);
        const next = elements.map((el) => {
          if (!targetSet.has(el.id)) return el;
          const patch: Record<string, unknown> = {};
          if (command.fill !== undefined && el.type !== "text") {
            patch.backgroundColor = command.fill;
            patch.fillStyle = "solid";
          }
          if (command.stroke !== undefined) {
            patch.strokeColor = command.stroke;
          }
          if (command.opacity !== undefined) {
            const rawOp = command.opacity;
            const normalizedOp =
              rawOp > 0 && rawOp < 1
                ? Math.round(rawOp * 100)
                : Math.round(Math.max(0, Math.min(100, rawOp)));
            patch.opacity = normalizedOp;
          }
          if (command.fontFamily !== undefined && el.type === "text") {
            patch.fontFamily = command.fontFamily;
          }
          return bumpVersion({ ...el, ...patch } as ExcalidrawElement);
        });
        this.adapter.updateScene({
          elements: next,
          selectedIds,
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Updated styling for ${resolved.ids.length} element(s).`,
          affectedIds: resolved.ids,
        };
      }

      case "align_elements": {
        const resolved = this.resolveOrFail(command.target, elements, selectedIds);
        if ("errorResult" in resolved) return resolved.errorResult;
        const targets = elements.filter((e) => resolved.ids.includes(e.id));
        if (targets.length < 2) {
          return { status: "not_found", message: "Need at least 2 elements to align." };
        }
        const minX = Math.min(...targets.map((t) => t.x));
        const maxX = Math.max(...targets.map((t) => t.x + t.width));
        const minY = Math.min(...targets.map((t) => t.y));
        const maxY = Math.max(...targets.map((t) => t.y + t.height));
        const midX = (minX + maxX) / 2;
        const midY = (minY + maxY) / 2;

        const deltas = new Map<string, { dx: number; dy: number }>();
        for (const t of targets) {
          let dx = 0;
          let dy = 0;
          if (command.axis === "left") dx = minX - t.x;
          else if (command.axis === "right") dx = maxX - (t.x + t.width);
          else if (command.axis === "center-h") dx = midX - (t.x + t.width / 2);
          else if (command.axis === "top") dy = minY - t.y;
          else if (command.axis === "bottom") dy = maxY - (t.y + t.height);
          else if (command.axis === "center-v") dy = midY - (t.y + t.height / 2);
          deltas.set(t.id, { dx, dy });
        }

        const next = elements.map((el) => {
          const cid = el.type === "text" ? (el as { containerId?: string | null }).containerId : null;
          const d = deltas.get(el.id) ?? (cid ? deltas.get(cid) : undefined);
          if (!d) return el;
          return bumpVersion({ ...el, x: el.x + d.dx, y: el.y + d.dy } as ExcalidrawElement);
        });

        this.adapter.updateScene({
          elements: next,
          selectedIds,
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Aligned ${targets.length} elements (${command.axis}).`,
          affectedIds: resolved.ids,
        };
      }

      case "distribute_elements": {
        const resolved = this.resolveOrFail(command.target, elements, selectedIds);
        if ("errorResult" in resolved) return resolved.errorResult;
        const targets = elements.filter((e) => resolved.ids.includes(e.id));
        if (targets.length < 3) {
          return { status: "not_found", message: "Need at least 3 elements to distribute evenly." };
        }
        const sorted = [...targets].sort((a, b) =>
          command.axis === "horizontal" ? a.x - b.x : a.y - b.y,
        );
        const first = sorted[0]!;
        const last = sorted[sorted.length - 1]!;
        const deltas = new Map<string, { dx: number; dy: number }>();

        if (command.axis === "horizontal") {
          const totalW = sorted.reduce((acc, el) => acc + el.width, 0);
          const span = last.x + last.width - first.x;
          const gap = (span - totalW) / (sorted.length - 1);
          let cursor = first.x;
          for (const el of sorted) {
            deltas.set(el.id, { dx: cursor - el.x, dy: 0 });
            cursor += el.width + gap;
          }
        } else {
          const totalH = sorted.reduce((acc, el) => acc + el.height, 0);
          const span = last.y + last.height - first.y;
          const gap = (span - totalH) / (sorted.length - 1);
          let cursor = first.y;
          for (const el of sorted) {
            deltas.set(el.id, { dx: 0, dy: cursor - el.y });
            cursor += el.height + gap;
          }
        }

        const next = elements.map((el) => {
          const cid = el.type === "text" ? (el as { containerId?: string | null }).containerId : null;
          const d = deltas.get(el.id) ?? (cid ? deltas.get(cid) : undefined);
          if (!d) return el;
          return bumpVersion({ ...el, x: el.x + d.dx, y: el.y + d.dy } as ExcalidrawElement);
        });

        this.adapter.updateScene({
          elements: next,
          selectedIds,
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Distributed ${targets.length} elements ${command.axis}ly.`,
          affectedIds: resolved.ids,
        };
      }

      case "rename_node": {
        const resolved = this.resolveOrFail(command.target, elements, selectedIds);
        if ("errorResult" in resolved) return resolved.errorResult;
        const targetId = resolved.ids[0]!;
        const targetEl = elements.find((e) => e.id === targetId)!;

        if (targetEl.type === "text") {
          const next = elements.map((el) =>
            el.id === targetId
              ? bumpVersion({ ...el, text: command.newLabel, originalText: command.newLabel } as ExcalidrawElement)
              : el,
          );
          this.adapter.updateScene({ elements: next, selectedIds, captureUpdate: "IMMEDIATELY" });
          return { status: "executed", message: `Renamed to "${command.newLabel}".`, affectedIds: [targetId] };
        }

        const existingText = elements.find(
          (e) =>
            !e.isDeleted &&
            e.type === "text" &&
            (e as { containerId?: string | null }).containerId === targetId,
        );

        if (existingText) {
          const next = elements.map((el) =>
            el.id === existingText.id
              ? bumpVersion({
                  ...el,
                  text: command.newLabel,
                  originalText: command.newLabel,
                } as ExcalidrawElement)
              : el,
          );
          this.adapter.updateScene({ elements: next, selectedIds, captureUpdate: "IMMEDIATELY" });
        } else {
          const boundText = createBoundTextElement(
            targetId,
            command.newLabel,
            targetEl.x,
            targetEl.y,
            targetEl.width,
            targetEl.height,
          );
          const next = elements.map((el) =>
            el.id === targetId
              ? bumpVersion({
                  ...el,
                  boundElements: [...(el.boundElements ?? []), { id: boundText.id, type: "text" as const }],
                } as ExcalidrawElement)
              : el,
          );
          this.adapter.updateScene({
            elements: [...next, boundText],
            selectedIds,
            captureUpdate: "IMMEDIATELY",
          });
        }
        return {
          status: "executed",
          message: `Renamed node to "${command.newLabel}".`,
          affectedIds: [targetId],
        };
      }

      case "reorganize_diagram":
      case "change_layout_direction": {
        const shapeNodes = elements.filter(isShapeNode);
        if (shapeNodes.length === 0) {
          return { status: "not_found", message: "No diagram nodes found to layout." };
        }
        const direction = command.direction ?? "DOWN";
        const mode = direction === "RIGHT" ? "mindmap" : "diagram";

        const aiNodes: AINode[] = shapeNodes.map((n) => ({
          id: n.id,
          label: getElementDisplayLabel(n, elements),
          shape: n.type as "rectangle" | "ellipse" | "diamond",
          width: n.width,
          height: n.height,
        }));

        const arrowMap = new Map<string, ExcalidrawElement>();
        const aiEdges: AIEdge[] = [];
        for (const el of elements) {
          if (el.isDeleted || el.type !== "arrow") continue;
          const from = (el as { startBinding?: { elementId: string } | null }).startBinding?.elementId;
          const to = (el as { endBinding?: { elementId: string } | null }).endBinding?.elementId;
          if (from && to) {
            arrowMap.set(`${from}->${to}`, el);
            aiEdges.push({ from, to });
          }
        }

        const originX = Math.min(...shapeNodes.map((n) => n.x));
        const originY = Math.min(...shapeNodes.map((n) => n.y));
        const elkOut = await layoutAndRouteWithElk(aiNodes, aiEdges, mode, { x: originX, y: originY });

        const posDelta = new Map<string, { dx: number; dy: number }>();
        const nextNodes = new Map<string, ExcalidrawElement>();
        for (const n of shapeNodes) {
          const layout = elkOut.nodes.get(n.id);
          if (!layout) continue;
          posDelta.set(n.id, { dx: layout.x - n.x, dy: layout.y - n.y });
          nextNodes.set(
            n.id,
            bumpVersion({ ...n, x: layout.x, y: layout.y, width: layout.width, height: layout.height } as ExcalidrawElement),
          );
        }

        const next = elements.map((el) => {
          if (nextNodes.has(el.id)) return nextNodes.get(el.id)!;
          if (el.type === "text") {
            const cid = (el as { containerId?: string | null }).containerId;
            const d = cid ? posDelta.get(cid) : undefined;
            if (d) {
              return bumpVersion({ ...el, x: el.x + d.dx, y: el.y + d.dy } as ExcalidrawElement);
            }
          }
          if (el.type === "arrow") {
            const from = (el as { startBinding?: { elementId: string } | null }).startBinding?.elementId;
            const to = (el as { endBinding?: { elementId: string } | null }).endBinding?.elementId;
            if (from && to) {
              const key = `${from}->${to}`;
              const route = elkOut.edgeRoutes.get(key);
              const fromNode = nextNodes.get(from) ?? elements.find((e) => e.id === from);
              const toNode = nextNodes.get(to) ?? elements.find((e) => e.id === to);
              const pts =
                route && route.length >= 2
                  ? route
                  : fromNode && toNode
                    ? computeBoundaryOrthogonalRoute(fromNode, toNode, shapeNodes)
                    : null;
              if (pts && pts.length >= 2) {
                const start = pts[0]!;
                const relPts = pts.map((p) => [p.x - start.x, p.y - start.y] as [number, number]);
                const xs = relPts.map((p) => p[0]);
                const ys = relPts.map((p) => p[1]);
                return bumpVersion({
                  ...el,
                  x: start.x,
                  y: start.y,
                  width: Math.max(1, Math.max(...xs) - Math.min(...xs)),
                  height: Math.max(1, Math.max(...ys) - Math.min(...ys)),
                  points: relPts,
                } as ExcalidrawElement);
              }
            }
          }
          return el;
        });

        this.adapter.updateScene({ elements: next, selectedIds, captureUpdate: "IMMEDIATELY" });
        return {
          status: "executed",
          message: `Reorganized diagram (${direction === "RIGHT" ? "horizontal" : "vertical"} layout).`,
          affectedIds: shapeNodes.map((n) => n.id),
        };
      }

      case "remove_unnecessary_connections":
      case "simplify_diagram": {
        const seenPairs = new Set<string>();
        const removeIds = new Set<string>();
        for (const el of elements) {
          if (el.isDeleted || el.type !== "arrow") continue;
          const from = (el as { startBinding?: { elementId: string } | null }).startBinding?.elementId;
          const to = (el as { endBinding?: { elementId: string } | null }).endBinding?.elementId;
          if (!from || !to || from === to) {
            removeIds.add(el.id);
            continue;
          }
          const key = `${from}->${to}`;
          if (seenPairs.has(key)) {
            removeIds.add(el.id);
          } else {
            seenPairs.add(key);
          }
        }
        if (removeIds.size === 0) {
          return { status: "not_found", message: "No redundant or duplicate connections found." };
        }
        const fullRemove = collectBoundTextIds(removeIds, elements);
        const next = elements.filter((e) => !fullRemove.has(e.id));
        this.adapter.updateScene({ elements: next, selectedIds: {}, captureUpdate: "IMMEDIATELY" });
        return {
          status: "executed",
          message: `Removed ${removeIds.size} redundant connection(s).`,
          affectedIds: [...removeIds],
        };
      }

      case "add_missing_connections": {
        const shapeNodes = elements.filter(isShapeNode);
        if (shapeNodes.length < 2) {
          return { status: "not_found", message: "Need at least 2 nodes to connect." };
        }
        const connected = new Set<string>();
        for (const el of elements) {
          if (el.isDeleted || el.type !== "arrow") continue;
          const from = (el as { startBinding?: { elementId: string } | null }).startBinding?.elementId;
          const to = (el as { endBinding?: { elementId: string } | null }).endBinding?.elementId;
          if (from) connected.add(from);
          if (to) connected.add(to);
        }
        const sorted = [...shapeNodes].sort((a, b) => a.y - b.y || a.x - b.x);
        const newArrows: ExcalidrawElement[] = [];
        for (let i = 0; i < sorted.length - 1; i++) {
          const curr = sorted[i]!;
          const nextNode = sorted[i + 1]!;
          if (!connected.has(curr.id) || !connected.has(nextNode.id)) {
            newArrows.push(this.buildArrowElement(curr, nextNode));
            connected.add(curr.id);
            connected.add(nextNode.id);
          }
        }
        if (newArrows.length === 0) {
          return { status: "not_found", message: "All nodes already have connections." };
        }
        this.adapter.updateScene({
          elements: [...elements, ...newArrows],
          selectedIds,
          captureUpdate: "IMMEDIATELY",
        });
        return {
          status: "executed",
          message: `Added ${newArrows.length} missing connection(s).`,
          affectedIds: newArrows.map((a) => a.id),
        };
      }

      case "expand_section": {
        const target = command.target ?? { kind: "selection" };
        const res = resolveTarget(target, elements, selectedIds);
        const targetIds = res.status === "resolved" ? res.elements.map((e) => e.id) : [];
        if (this.adapter.onExpandSection) {
          await this.adapter.onExpandSection(targetIds, command.prompt);
          return {
            status: "executed",
            message: "Triggered section expansion.",
            affectedIds: targetIds,
          };
        }
        return {
          status: "not_found",
          message: "Select a node or section and use AI Studio to expand it.",
        };
      }

      default: {
        return {
          status: "error",
          message: `Unsupported command: ${(command as { type: string }).type}`,
        };
      }
    }
  }

  private buildArrowElement(fromEl: ExcalidrawElement, toEl: ExcalidrawElement): ExcalidrawElement {
    const pts = computeBoundaryOrthogonalRoute(fromEl, toEl, [fromEl, toEl]);
    const start = pts[0]!;
    const relPts = pts.map((p) => [p.x - start.x, p.y - start.y] as [number, number]);
    const xs = relPts.map((p) => p[0]);
    const ys = relPts.map((p) => p[1]);
    return {
      ...baseShapeProps(
        makeCmdId("arr"),
        "arrow",
        start.x,
        start.y,
        Math.max(1, Math.max(...xs) - Math.min(...xs)),
        Math.max(1, Math.max(...ys) - Math.min(...ys)),
      ),
      roundness: { type: 2 },
      points: relPts,
      lastCommittedPoint: null,
      startBinding: { elementId: fromEl.id, focus: 0, gap: 4 },
      endBinding: { elementId: toEl.id, focus: 0, gap: 4 },
      startArrowhead: null,
      endArrowhead: "arrow",
      elbowed: false,
    } as unknown as ExcalidrawElement;
  }
}
