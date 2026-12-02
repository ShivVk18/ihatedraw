import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AICursorState, ConstructionStatus } from "./construction-controller";
import type { AIConstructionPreferences } from "./construction-prefs";
import {
  compileEdgeElements,
  compileGroupContainerElements,
  compileNodeElements,
  IncrementalLayoutCoordinator,
  type PositionedAINode,
} from "./incremental-layout";
import { placeEdgeLabelSafely, type RectBox } from "./geometry-check";
import type { GenerationQualityMode } from "./key-store";
import type { GenerationMetricsTracker } from "./perf-metrics";
import type { AIEdge, AIGenerationMode } from "./schema";
import type { AIStreamEvent } from "./stream-protocol";

export interface StreamingSessionCallbacks {
  onUpsertElements: (elements: ExcalidrawElement[]) => void;
  onRemoveElements: (ids: string[]) => void;
  onCursorUpdate: (cursor: AICursorState) => void;
  onStatusChange: (status: ConstructionStatus, actionLabel?: string) => void;
  onAwarenessBroadcast?: (cursor: { x: number; y: number; action: string } | null) => void;
  onExplanation?: (explanation: string) => void;
}

type QueuedWork =
  | { kind: "node"; node: PositionedAINode }
  | { kind: "edge"; edge: AIEdge };

/**
 * Coordinates real-time streaming AI diagram construction:
 * - Buffers incoming events if the user pauses animation (without stopping the LLM stream).
 * - Renders nodes immediately as they arrive with AI cursor movement.
 * - Ensures edges only render after both endpoint nodes exist.
 * - Reconciles final layout when `markStreamCompleted()` is called.
 */
export class StreamingConstructionSession {
  private readonly layout = new IncrementalLayoutCoordinator();
  private readonly queue: QueuedWork[] = [];
  private readonly elementMap = new Map<string, ExcalidrawElement>();
  private status: ConstructionStatus = "running";
  private streamDone = false;
  private processing = false;
  private rafId: number | null = null;
  private lastAwarenessAt = 0;
  private cursorX = 160;
  private cursorY = 140;

  constructor(
    private readonly mode: AIGenerationMode,
    private readonly prefs: AIConstructionPreferences,
    private readonly reducedMotion: boolean,
    private readonly callbacks: StreamingSessionCallbacks,
    private readonly options?: {
      qualityMode?: GenerationQualityMode;
      metrics?: GenerationMetricsTracker;
    },
  ) {
    this.callbacks.onStatusChange("running", "Planning diagram…");
  }

  getStatus(): ConstructionStatus {
    return this.status;
  }

  getConstructedIds(): string[] {
    return Array.from(this.elementMap.keys());
  }

  getBufferedCount(): number {
    return this.queue.length;
  }

  enqueueEvent(event: AIStreamEvent): void {
    if (this.status === "cancelled") return;

    if (event.type === "planning_started") {
      if (this.status === "running") {
        this.callbacks.onStatusChange("running", "Planning diagram…");
      }
      return;
    }

    if (event.type === "group_created") {
      this.layout.addGroup({ id: event.id, label: event.label });
      return;
    }

    if (event.type === "node_created") {
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
      const added = this.layout.addNode(event.node);
      this.options?.metrics?.addLayoutTime(
        (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0,
      );
      if (!added) return;
      this.queue.push({ kind: "node", node: added.positioned });
      for (const re of added.readyEdges) {
        this.queue.push({ kind: "edge", edge: re });
      }
      this.options?.metrics?.recordQueueDepth(this.queue.length);
      this.pump();
      return;
    }

    if (event.type === "edge_created") {
      if (this.layout.addEdge(event.edge)) {
        this.queue.push({ kind: "edge", edge: event.edge });
        this.pump();
      }
      return;
    }

    if (event.type === "generation_completed") {
      if (event.explanation) {
        this.callbacks.onExplanation?.(event.explanation);
      }
      this.markStreamCompleted();
    }
  }

  markStreamCompleted(): void {
    this.streamDone = true;
    this.pump();
  }

  pause(): void {
    if (this.status !== "running") return;
    this.status = "paused";
    this.clearTimer();
    this.callbacks.onStatusChange("paused", "Paused (buffering stream)");
  }

  resume(): void {
    if (this.status !== "paused") return;
    this.status = "running";
    this.callbacks.onStatusChange("running", "Resuming…");
    this.pump();
  }

  skip(): void {
    if (this.status === "cancelled" || this.status === "completed") return;
    this.clearTimer();
    this.processing = false;
    while (this.queue.length > 0) {
      const item = this.queue.shift()!;
      this.applyWorkImmediately(item);
    }
    this.reconcileAndFinish();
  }

  cancel(): void {
    if (this.status === "cancelled") return;
    this.status = "cancelled";
    this.clearTimer();
    this.queue.length = 0;
    this.processing = false;
    this.callbacks.onCursorUpdate({ visible: false, x: this.cursorX, y: this.cursorY, action: "" });
    this.callbacks.onAwarenessBroadcast?.(null);
    this.callbacks.onStatusChange("cancelled");
  }

  private pump(): void {
    if (this.status !== "running" || this.processing) return;

    if (this.queue.length === 0) {
      if (this.streamDone) {
        this.reconcileAndFinish();
      }
      return;
    }

    if (this.prefs.style === "instant" || this.reducedMotion) {
      while (this.queue.length > 0) {
        this.applyWorkImmediately(this.queue.shift()!);
      }
      if (this.streamDone) this.reconcileAndFinish();
      return;
    }

    const item = this.queue.shift()!;
    this.processing = true;
    this.animateItem(item);
  }

  private applyWorkImmediately(item: QueuedWork): void {
    if (item.kind === "node") {
      const { shapeEl, labelEl } = compileNodeElements(item.node);
      if (shapeEl) this.elementMap.set(shapeEl.id, shapeEl);
      this.elementMap.set(labelEl.id, labelEl);
      this.options?.metrics?.markFirstVisibleNode();
      this.callbacks.onUpsertElements(Array.from(this.elementMap.values()));
    } else {
      const from = this.layout.getNode(item.edge.from);
      const to = this.layout.getNode(item.edge.to);
      if (!from || !to) return;
      const edgeIdx = this.layout.getAllEdges().indexOf(item.edge);
      const { arrowEl, labelEl } = compileEdgeElements(
        item.edge,
        from,
        to,
        this.layout.getAllNodes(),
        undefined,
        Math.max(0, edgeIdx),
      );
      this.elementMap.set(arrowEl.id, arrowEl);
      if (labelEl) this.elementMap.set(labelEl.id, labelEl);
      this.callbacks.onUpsertElements(Array.from(this.elementMap.values()));
    }
  }

  private animateItem(item: QueuedWork): void {
    const speedMult = this.prefs.speed === "slow" ? 1.6 : this.prefs.speed === "fast" ? 0.45 : 1.0;
    // Compress step duration dynamically as queue depth grows so animation never bottlenecks the stream.
    const queueScale =
      this.queue.length > 0 ? Math.max(0.25, 1 / (1 + this.queue.length * 0.3)) : 1;
    const baseMs = item.kind === "node" ? 320 : 260;
    const duration = Math.round(baseMs * speedMult * queueScale);

    let targetX = this.cursorX;
    let targetY = this.cursorY;
    let action = "Creating nodes…";

    if (item.kind === "node") {
      targetX = item.node.x + item.node.width + 10;
      targetY = item.node.y + 8;
      action = "Creating nodes…";
    } else {
      const to = this.layout.getNode(item.edge.to);
      if (to) {
        targetX = to.x + 10;
        targetY = to.y + 10;
      }
      action = "Drawing connections…";
    }

    this.callbacks.onStatusChange("running", action);

    const startX = this.cursorX;
    const startY = this.cursorY;
    const startAt = typeof performance !== "undefined" ? performance.now() : Date.now();

    const stepFrame = (now: number) => {
      if (this.status !== "running") {
        this.processing = false;
        if (this.status === "paused") this.queue.unshift(item);
        return;
      }

      const elapsed = now - startAt;
      const progress = Math.min(1, elapsed / Math.max(duration, 1));
      const eased = 1 - Math.pow(1 - progress, 3);

      this.cursorX = startX + (targetX - startX) * eased;
      this.cursorY = startY + (targetY - startY) * eased;

      if (this.prefs.style === "cursor" && this.prefs.cursorVisible) {
        this.callbacks.onCursorUpdate({
          visible: true,
          x: this.cursorX,
          y: this.cursorY,
          action,
        });
        if (now - this.lastAwarenessAt >= 120) {
          this.lastAwarenessAt = now;
          this.callbacks.onAwarenessBroadcast?.({
            x: Math.round(this.cursorX),
            y: Math.round(this.cursorY),
            action,
          });
        }
      }

      if (progress < 1 && typeof requestAnimationFrame === "function") {
        this.rafId = requestAnimationFrame(stepFrame);
        return;
      }

      this.applyWorkImmediately(item);
      this.processing = false;
      this.pump();
    };

    if (typeof requestAnimationFrame === "function") {
      this.rafId = requestAnimationFrame(stepFrame);
    } else {
      this.applyWorkImmediately(item);
      this.processing = false;
      this.pump();
    }
  }

  private reconcileAndFinish(): void {
    if (this.status === "cancelled" || this.status === "completed") return;

    if (this.prefs.autoLayout && this.layout.getAllNodes().length > 1) {
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
      this.callbacks.onStatusChange("running", "Organizing layout…");
      void this.layout
        .reconcileFinalLayoutWithElk(this.mode)
        .then(({ nodeUpdates, groupBoxes, edgeRoutes, edgeLabels }) => {
          if (this.status === "cancelled") return;

          // Prepend group containers so they render behind nodes
          const groupElements: ExcalidrawElement[] = [];
          for (const gbox of groupBoxes.values()) {
            groupElements.push(...compileGroupContainerElements(gbox));
          }
          if (groupElements.length > 0) {
            const existing = Array.from(this.elementMap.entries());
            this.elementMap.clear();
            for (const ge of groupElements) this.elementMap.set(ge.id, ge);
            for (const [k, v] of existing) this.elementMap.set(k, v);
          }

          const nodeBoxes: RectBox[] = [];
          for (const node of this.layout.getAllNodes()) {
            const next = nodeUpdates.get(node.id);
            if (!next) continue;
            nodeBoxes.push({ id: node.id, ...next });
            const shapeEl = this.elementMap.get(node.exShapeId);
            if (shapeEl) {
              this.elementMap.set(node.exShapeId, {
                ...shapeEl,
                x: next.x,
                y: next.y,
                width: next.width,
                height: next.height,
              } as ExcalidrawElement);
            }
            if (node.exLabelId) {
              const lblEl = this.elementMap.get(node.exLabelId);
              if (lblEl) {
                const padX = node.measured?.paddingX ?? 22;
                this.elementMap.set(node.exLabelId, {
                  ...lblEl,
                  x: next.x + padX,
                  y: next.y + Math.max(6, (next.height - lblEl.height) / 2),
                  width: Math.max(40, next.width - padX * 2),
                } as ExcalidrawElement);
              }
            }
          }

          // Apply ELK boundary-attached orthogonal routes and reposition edge labels
          const placedLabels: RectBox[] = [];
          for (const el of this.elementMap.values()) {
            const rk = (el.customData as { routeKey?: string } | undefined)?.routeKey;
            if (!rk) continue;
            const absPts = edgeRoutes.get(rk);
            if (!absPts || absPts.length < 2) continue;

            if (el.type === "arrow") {
              const originPt = absPts[0]!;
              const relPts = absPts.map((p) => [
                Math.round(p.x - originPt.x),
                Math.round(p.y - originPt.y),
              ]);
              let minRx = 0;
              let minRy = 0;
              let maxRx = 0;
              let maxRy = 0;
              for (const [rx, ry] of relPts) {
                minRx = Math.min(minRx, rx);
                minRy = Math.min(minRy, ry);
                maxRx = Math.max(maxRx, rx);
                maxRy = Math.max(maxRy, ry);
              }
              this.elementMap.set(el.id, {
                ...el,
                x: originPt.x,
                y: originPt.y,
                width: Math.max(1, maxRx - minRx),
                height: Math.max(1, maxRy - minRy),
                points: relPts,
                elbowed: relPts.length > 2,
              } as unknown as ExcalidrawElement);
            } else if (el.type === "text") {
              const elkLbl = edgeLabels.get(rk);
              const pos = elkLbl
                ? { x: elkLbl.x, y: elkLbl.y }
                : placeEdgeLabelSafely(absPts, el.width, el.height, nodeBoxes, placedLabels);
              placedLabels.push({ id: el.id, x: pos.x, y: pos.y, width: el.width, height: el.height });
              this.elementMap.set(el.id, {
                ...el,
                x: pos.x,
                y: pos.y,
              } as ExcalidrawElement);
            }
          }

          this.callbacks.onUpsertElements(Array.from(this.elementMap.values()));
          this.options?.metrics?.addLayoutTime(
            (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0,
          );
        })
        .catch(() => {
          // Keep valid incremental positions if ELK fails
        })
        .finally(() => {
          if (this.status === "cancelled") return;
          this.options?.metrics?.finish();
          this.callbacks.onCursorUpdate({ visible: false, x: this.cursorX, y: this.cursorY, action: "" });
          this.callbacks.onAwarenessBroadcast?.(null);
          this.status = "completed";
          this.callbacks.onStatusChange("completed", "Finalizing…");
        });
      return;
    }

    this.options?.metrics?.finish();
    this.callbacks.onCursorUpdate({ visible: false, x: this.cursorX, y: this.cursorY, action: "" });
    this.callbacks.onAwarenessBroadcast?.(null);
    this.status = "completed";
    this.callbacks.onStatusChange("completed", "Finalizing…");
  }

  private clearTimer(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
