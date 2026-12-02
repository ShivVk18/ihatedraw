import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import {
  buildConnectorConstructionPath,
  sampleConnectorAtProgress,
  type ConnectorConstructionPath,
} from "./connector-path";
import {
  adaptiveMs,
  DEFAULT_TIMING_RANGES,
  samplePolyline,
  type AICursorState,
  type ConstructionStatus,
} from "./construction-controller";
import { computeBoundaryOrthogonalRoute } from "./elk-layout";
import type { AIConstructionPreferences } from "./construction-prefs";
import {
  compileEdgeElements,
  compileGroupContainerElements,
  compileNodeElements,
  IncrementalLayoutCoordinator,
  type PositionedAINode,
} from "./incremental-layout";
import type { GenerationQualityMode } from "./key-store";
import type { GenerationMetricsTracker } from "./perf-metrics";
import type { AIEdge, AIGenerationMode } from "./schema";
import type { AIStreamEvent } from "./stream-protocol";

export interface StreamingSessionCallbacks {
  onUpsertElements: (elements: ExcalidrawElement[]) => void;
  onCommitElements?: (elements: ExcalidrawElement[]) => void;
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
  private readonly layout: IncrementalLayoutCoordinator;
  private readonly queue: QueuedWork[] = [];
  private readonly elementMap = new Map<string, ExcalidrawElement>();
  private status: ConstructionStatus = "running";
  private streamDone = false;
  private layoutReconciled = false;
  private processing = false;
  private finalEdgeRoutes = new Map<string, Array<{ x: number; y: number }>>();
  private finalEdgeLabels = new Map<string, { x: number; y: number; width: number; height: number }>();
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
      origin?: { x: number; y: number };
      diagramId?: string;
    },
  ) {
    this.layout = new IncrementalLayoutCoordinator(options?.origin, options?.diagramId);
    if (options?.origin) {
      this.cursorX = options.origin.x;
      this.cursorY = options.origin.y;
    }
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
      // Phase A: progressively render nodes only; edges wait for Phase B final layout.
      this.queue.push({ kind: "node", node: added.positioned });
      this.options?.metrics?.recordQueueDepth(this.queue.length);
      this.pump();
      return;
    }

    if (event.type === "edge_created") {
      // Buffer edges until Phase B computes final validated routes.
      this.layout.addEdge(event.edge);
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
    if (!this.layoutReconciled) {
      this.reconcileAndStartPhaseC(true);
    } else {
      this.finishSession();
    }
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
        if (!this.layoutReconciled) {
          this.reconcileAndStartPhaseC();
        } else {
          this.finishSession();
        }
      }
      return;
    }

    if (this.prefs.style === "instant" || this.reducedMotion) {
      while (this.queue.length > 0) {
        this.applyWorkImmediately(this.queue.shift()!);
      }
      if (this.streamDone) {
        if (!this.layoutReconciled) {
          this.reconcileAndStartPhaseC(true);
        } else {
          this.finishSession();
        }
      }
      return;
    }

    const item = this.queue.shift()!;
    this.processing = true;
    this.animateItem(item);
  }

  private applyWorkImmediately(item: QueuedWork): void {
    if (item.kind === "node") {
      const { shapeEl, labelEl } = compileNodeElements(item.node, this.layout.diagramId);
      if (shapeEl) this.elementMap.set(shapeEl.id, shapeEl);
      this.elementMap.set(labelEl.id, labelEl);
      this.options?.metrics?.markFirstVisibleNode();
      this.callbacks.onUpsertElements(Array.from(this.elementMap.values()));
    } else {
      const from = this.layout.getNode(item.edge.from);
      const to = this.layout.getNode(item.edge.to);
      if (!from || !to) return;
      const edgeIdx = this.layout.getAllEdges().indexOf(item.edge);
      const rk = item.edge.id ?? `${item.edge.from}->${item.edge.to}:${Math.max(0, edgeIdx)}`;
      const routedPts = this.finalEdgeRoutes.get(rk);
      const { arrowEl, labelEl } = compileEdgeElements(
        item.edge,
        from,
        to,
        this.layout.getAllNodes(),
        routedPts,
        Math.max(0, edgeIdx),
        this.layout.diagramId,
      );
      const elkLbl = this.finalEdgeLabels.get(rk);
      if (labelEl && elkLbl) {
        (labelEl as { x: number; y: number }).x = elkLbl.x;
        (labelEl as { x: number; y: number }).y = elkLbl.y;
      }
      this.elementMap.set(arrowEl.id, arrowEl);
      if (labelEl) this.elementMap.set(labelEl.id, labelEl);
      this.callbacks.onUpsertElements(Array.from(this.elementMap.values()));
    }
  }

  private itemCounter = 0;

  private animateItem(item: QueuedWork): void {
    const idx = this.itemCounter++;
    const speed = this.prefs.speed;
    // Compress step duration gently as queue depth grows so animation never blocks streaming.
    const queueScale =
      this.queue.length > 0 ? Math.max(0.35, 1 / (1 + this.queue.length * 0.25)) : 1;

    type SubPhase = {
      action: string;
      durationMs: number;
      targetX: number;
      targetY: number;
      pathPoints?: Array<{ x: number; y: number }>;
      connectorPath?: ConnectorConstructionPath;
      onProgress?: (eased: number, frameTip?: { x: number; y: number }) => void;
      onComplete?: () => void;
    };

    const phases: SubPhase[] = [];

    if (item.kind === "node") {
      const anchorX = item.node.x + item.node.width + 10;
      const anchorY = item.node.y + 8;
      const distFactor = Math.min(1, Math.hypot(anchorX - this.cursorX, anchorY - this.cursorY) / 700);
      const perimFactor = Math.min(
        1,
        Math.max(0, (2 * (item.node.width + item.node.height) - 260) / 640),
      );
      const { shapeEl, labelEl } = compileNodeElements(item.node, this.layout.diagramId);

      if (this.prefs.style === "cursor" && this.prefs.cursorVisible) {
        phases.push({
          action: "Positioning",
          durationMs: Math.round(
            adaptiveMs(DEFAULT_TIMING_RANGES.cursorMove, distFactor, idx, speed) * queueScale,
          ),
          targetX: anchorX,
          targetY: anchorY,
        });
      }

      phases.push({
        action: "Drawing node",
        durationMs: Math.round(
          adaptiveMs(DEFAULT_TIMING_RANGES.nodeOutline, perimFactor, idx, speed) * queueScale,
        ),
        targetX: anchorX,
        targetY: anchorY,
        onComplete: () => {
          if (shapeEl) {
            this.elementMap.set(shapeEl.id, shapeEl);
            this.options?.metrics?.markFirstVisibleNode();
            this.callbacks.onUpsertElements(Array.from(this.elementMap.values()));
          }
        },
      });

      phases.push({
        action: "Labeling",
        durationMs: this.prefs.textReveal
          ? Math.round(adaptiveMs(DEFAULT_TIMING_RANGES.textReveal, 0.4, idx, speed) * queueScale)
          : 0,
        targetX: anchorX,
        targetY: anchorY,
        onComplete: () => {
          this.elementMap.set(labelEl.id, labelEl);
          this.options?.metrics?.markFirstVisibleNode();
          this.callbacks.onUpsertElements(Array.from(this.elementMap.values()));
        },
      });

      if (this.queue.length <= 2) {
        phases.push({
          action: "Reviewing",
          durationMs: Math.round(
            adaptiveMs(DEFAULT_TIMING_RANGES.nodePause, 0.35, idx, speed) * queueScale,
          ),
          targetX: anchorX,
          targetY: anchorY,
        });
      }
    } else {
      const from = this.layout.getNode(item.edge.from);
      const to = this.layout.getNode(item.edge.to);
      if (!from || !to) {
        this.processing = false;
        this.pump();
        return;
      }
      const edgeIdx = this.layout.getAllEdges().indexOf(item.edge);
      const rk = item.edge.id ?? `${item.edge.from}->${item.edge.to}:${Math.max(0, edgeIdx)}`;
      const absPts =
        this.finalEdgeRoutes.get(rk) ??
        computeBoundaryOrthogonalRoute(from, to, this.layout.getAllNodes());
      const endArrowhead = item.edge.endArrowhead === "none" ? null : "arrow";
      const connectorPath = buildConnectorConstructionPath(absPts, endArrowhead);
      const startPt = connectorPath.sourcePoint;
      const endPt = connectorPath.targetPoint;
      const moveFactor = Math.min(1, Math.hypot(startPt.x - this.cursorX, startPt.y - this.cursorY) / 700);
      const pathFactor = Math.min(1, Math.max(0, (connectorPath.totalLength - 60) / 540));

      const { arrowEl, labelEl } = compileEdgeElements(
        item.edge,
        from,
        to,
        this.layout.getAllNodes(),
        absPts,
        Math.max(0, edgeIdx),
        this.layout.diagramId,
      );
      const elkLbl = this.finalEdgeLabels.get(rk);
      if (labelEl && elkLbl) {
        (labelEl as { x: number; y: number }).x = elkLbl.x;
        (labelEl as { x: number; y: number }).y = elkLbl.y;
      }

      if (this.prefs.style === "cursor" && this.prefs.cursorVisible) {
        phases.push({
          action: "Routing",
          durationMs: Math.round(
            adaptiveMs(DEFAULT_TIMING_RANGES.connectorApproach, moveFactor, idx, speed) * queueScale,
          ),
          targetX: startPt.x,
          targetY: startPt.y,
        });
        phases.push({
          action: "Starting edge",
          durationMs: Math.round(
            adaptiveMs(DEFAULT_TIMING_RANGES.sourcePause, 0, idx, speed) * queueScale,
          ),
          targetX: startPt.x,
          targetY: startPt.y,
        });
      }

      phases.push({
        action: "Connecting",
        durationMs: this.prefs.connectorAnimation
          ? Math.round(
              adaptiveMs(DEFAULT_TIMING_RANGES.connectorDraw, pathFactor, idx, speed) * queueScale,
            )
          : 0,
        targetX: endPt.x,
        targetY: endPt.y,
        connectorPath,
        onProgress: (eased) => {
          const frame = sampleConnectorAtProgress(connectorPath, eased);
          this.elementMap.set(arrowEl.id, {
            ...arrowEl,
            x: connectorPath.sourcePoint.x,
            y: connectorPath.sourcePoint.y,
            width: frame.width,
            height: frame.height,
            points: frame.relativePoints,
            elbowed: frame.relativePoints.length > 2,
            endArrowhead: null,
          } as unknown as ExcalidrawElement);
          this.callbacks.onUpsertElements(Array.from(this.elementMap.values()));
        },
        onComplete: () => {
          this.elementMap.set(arrowEl.id, {
            ...arrowEl,
            endArrowhead: null,
          } as unknown as ExcalidrawElement);
          this.callbacks.onUpsertElements(Array.from(this.elementMap.values()));
        },
      });

      phases.push({
        action: "Drawing arrowhead",
        durationMs: Math.round(
          adaptiveMs(DEFAULT_TIMING_RANGES.arrowheadDraw, labelEl ? 0.8 : 0.3, idx, speed) *
            queueScale,
        ),
        targetX: endPt.x,
        targetY: endPt.y,
        onComplete: () => {
          this.elementMap.set(arrowEl.id, arrowEl);
          if (labelEl) this.elementMap.set(labelEl.id, labelEl);
          this.callbacks.onUpsertElements(Array.from(this.elementMap.values()));
        },
      });

      if (this.queue.length <= 2) {
        phases.push({
          action: "Connected",
          durationMs: Math.round(
            adaptiveMs(DEFAULT_TIMING_RANGES.completionPause, 0.5, idx, speed) * queueScale,
          ),
          targetX: endPt.x,
          targetY: endPt.y,
        });
      }
    }

    let phaseIdx = 0;
    let startX = this.cursorX;
    let startY = this.cursorY;
    let phaseStartAt = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (phases[0]) {
      this.callbacks.onStatusChange("running", phases[0].action);
    }

    const stepFrame = (now: number) => {
      if (this.status !== "running") {
        this.processing = false;
        if (this.status === "paused") this.queue.unshift(item);
        return;
      }

      const phase = phases[phaseIdx];
      if (!phase) {
        this.processing = false;
        this.pump();
        return;
      }

      const elapsed = now - phaseStartAt;
      const progress = phase.durationMs <= 0 ? 1 : Math.min(1, elapsed / phase.durationMs);
      const eased =
        progress < 0.5
          ? 4 * progress * progress * progress
          : 1 - Math.pow(-2 * progress + 2, 3) / 2;

      if (phase.connectorPath) {
        const frame = sampleConnectorAtProgress(phase.connectorPath, eased);
        this.cursorX = frame.tip.x;
        this.cursorY = frame.tip.y;
        phase.onProgress?.(eased, frame.tip);
      } else if (phase.pathPoints && phase.pathPoints.length >= 2) {
        const pt = samplePolyline(phase.pathPoints, eased);
        this.cursorX = pt.x;
        this.cursorY = pt.y;
      } else {
        this.cursorX = startX + (phase.targetX - startX) * eased;
        this.cursorY = startY + (phase.targetY - startY) * eased;
      }

      if (this.prefs.style === "cursor" && this.prefs.cursorVisible) {
        this.callbacks.onCursorUpdate({
          visible: true,
          x: this.cursorX,
          y: this.cursorY,
          action: phase.action,
        });
        if (now - this.lastAwarenessAt >= 120) {
          this.lastAwarenessAt = now;
          this.callbacks.onAwarenessBroadcast?.({
            x: Math.round(this.cursorX),
            y: Math.round(this.cursorY),
            action: phase.action,
          });
        }
      }

      if (progress < 1 && typeof requestAnimationFrame === "function") {
        this.rafId = requestAnimationFrame(stepFrame);
        return;
      }

      phase.onComplete?.();
      phaseIdx += 1;
      if (phaseIdx < phases.length) {
        startX = this.cursorX;
        startY = this.cursorY;
        phaseStartAt = now;
        this.callbacks.onStatusChange("running", phases[phaseIdx]!.action);
        if (typeof requestAnimationFrame === "function") {
          this.rafId = requestAnimationFrame(stepFrame);
          return;
        }
      }

      this.processing = false;
      this.pump();
    };

    if (typeof requestAnimationFrame === "function") {
      this.rafId = requestAnimationFrame(stepFrame);
    } else {
      for (const p of phases) p.onComplete?.();
      this.processing = false;
      this.pump();
    }
  }

  private reconcileAndStartPhaseC(immediate = false): void {
    if (this.status === "cancelled" || this.status === "completed" || this.layoutReconciled) return;
    this.layoutReconciled = true;

    const enqueueOrApplyEdges = () => {
      const edges = this.layout.getAllEdges();
      if (immediate || this.prefs.style === "instant" || this.reducedMotion || !this.prefs.connectorAnimation) {
        for (const e of edges) {
          this.applyWorkImmediately({ kind: "edge", edge: e });
        }
        this.finishSession();
        return;
      }
      for (const e of edges) {
        this.queue.push({ kind: "edge", edge: e });
      }
      if (this.queue.length === 0) {
        this.finishSession();
      } else {
        this.pump();
      }
    };

    if (this.prefs.autoLayout && this.layout.getAllNodes().length > 1) {
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
      this.callbacks.onStatusChange("running", "Organizing layout…");
      void this.layout
        .reconcileFinalLayoutWithElk(this.mode)
        .then(({ nodeUpdates, groupBoxes, edgeRoutes, edgeLabels }) => {
          if (this.status === "cancelled") return;
          this.finalEdgeRoutes = edgeRoutes;
          this.finalEdgeLabels = edgeLabels;

          // Prepend group containers so they render behind nodes
          const groupElements: ExcalidrawElement[] = [];
          for (const gbox of groupBoxes.values()) {
            groupElements.push(...compileGroupContainerElements(gbox, this.layout.diagramId));
          }
          if (groupElements.length > 0) {
            const existing = Array.from(this.elementMap.entries());
            this.elementMap.clear();
            for (const ge of groupElements) this.elementMap.set(ge.id, ge);
            for (const [k, v] of existing) this.elementMap.set(k, v);
          }

          for (const node of this.layout.getAllNodes()) {
            const next = nodeUpdates.get(node.id);
            if (!next) continue;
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

          this.callbacks.onUpsertElements(Array.from(this.elementMap.values()));
          this.options?.metrics?.addLayoutTime(
            (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0,
          );
          enqueueOrApplyEdges();
        })
        .catch(() => {
          if (this.status !== "cancelled") enqueueOrApplyEdges();
        });
      return;
    }

    enqueueOrApplyEdges();
  }

  private finishSession(): void {
    if (this.status === "cancelled" || this.status === "completed") return;
    this.options?.metrics?.finish();
    this.callbacks.onCursorUpdate({ visible: false, x: this.cursorX, y: this.cursorY, action: "" });
    this.callbacks.onAwarenessBroadcast?.(null);
    const finalElements = Array.from(this.elementMap.values()).map((el) => ({
      ...el,
      opacity: 100,
    })) as ExcalidrawElement[];
    this.callbacks.onCommitElements?.(finalElements);
    this.status = "completed";
    this.callbacks.onStatusChange("completed", "Done");
  }

  private clearTimer(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
