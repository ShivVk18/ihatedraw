import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { CompiledDiagramBatches } from "./compiler";
import {
  DEFAULT_CONSTRUCTION_PREFS,
  type AIConstructionPreferences,
  type ConstructionSpeed,
} from "./construction-prefs";

export type ConstructionStatus =
  | "idle"
  | "running"
  | "paused"
  | "completed"
  | "cancelled";

export interface AICursorState {
  visible: boolean;
  x: number;
  y: number;
  action: string;
}

export type TimelineStepKind =
  | "move-cursor"
  | "draw-node"
  | "reveal-label"
  | "section-pause"
  | "draw-connector"
  | "reveal-arrowhead";

export interface TimelineStep {
  kind: TimelineStepKind;
  durationMs: number;
  targetX: number;
  targetY: number;
  elementId?: string;
  actionLabel: string;
}

const SPEED_MULTIPLIER: Record<ConstructionSpeed, number> = {
  slow: 1.6,
  normal: 1.0,
  fast: 0.45,
};

function adaptiveMs(baseMin: number, baseMax: number, index: number, speed: ConstructionSpeed): number {
  // Deterministic slight variation so movement feels natural rather than uniform/robotic.
  const t = ((index * 37) % 100) / 100;
  const raw = baseMin + (baseMax - baseMin) * t;
  return Math.round(raw * SPEED_MULTIPLIER[speed]);
}

/**
 * Builds a dependency-aware construction timeline:
 * 1. Nodes grouped by vertical section (created before any dependent connectors).
 * 2. Node outline -> bound label -> section pause.
 * 3. Connectors only after both endpoint nodes exist: origin -> path -> arrowhead + label.
 */
export function buildConstructionTimeline(
  compiled: CompiledDiagramBatches,
  prefs: AIConstructionPreferences = DEFAULT_CONSTRUCTION_PREFS,
): TimelineStep[] {
  const steps: TimelineStep[] = [];
  const speed = prefs.speed;

  // Map containerId -> bound text element
  const labelByContainer = new Map<string, ExcalidrawElement>();
  const freeLabels: ExcalidrawElement[] = [];
  for (const lbl of compiled.labelElements) {
    const cid = "containerId" in lbl ? (lbl.containerId as string | null) : null;
    if (cid) labelByContainer.set(cid, lbl);
    else freeLabels.push(lbl);
  }

  // Sort nodes top-to-bottom, left-to-right to form natural visual sections.
  const sortedNodes = [...compiled.nodeElements].sort((a, b) =>
    Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x,
  );

  let lastSectionY: number | null = null;
  sortedNodes.forEach((node, idx) => {
    if (prefs.pauseBetweenSections && lastSectionY !== null && Math.abs(node.y - lastSectionY) > 60) {
      steps.push({
        kind: "section-pause",
        durationMs: adaptiveMs(350, 500, idx, speed),
        targetX: node.x + node.width + 14,
        targetY: node.y + 8,
        actionLabel: "Next section",
      });
    }
    lastSectionY = node.y;

    // Offset cursor slightly to top-right edge so it never covers the node label.
    const anchorX = node.x + node.width + 10;
    const anchorY = node.y + 8;

    if (prefs.style === "cursor" && prefs.cursorVisible) {
      steps.push({
        kind: "move-cursor",
        durationMs: adaptiveMs(350, 650, idx, speed),
        targetX: anchorX,
        targetY: anchorY,
        actionLabel: "Positioning",
      });
    }

    steps.push({
      kind: "draw-node",
      durationMs: adaptiveMs(300, 450, idx, speed),
      targetX: anchorX,
      targetY: anchorY,
      elementId: node.id,
      actionLabel: "Drawing node",
    });

    const boundLbl = labelByContainer.get(node.id);
    if (boundLbl) {
      steps.push({
        kind: "reveal-label",
        durationMs: prefs.textReveal ? adaptiveMs(150, 250, idx, speed) : 0,
        targetX: anchorX,
        targetY: anchorY,
        elementId: boundLbl.id,
        actionLabel: "Labeling",
      });
    }
  });

  // Free-standing text elements
  freeLabels.forEach((lbl, idx) => {
    steps.push({
      kind: "reveal-label",
      durationMs: prefs.textReveal ? adaptiveMs(150, 250, idx, speed) : 0,
      targetX: lbl.x + lbl.width + 10,
      targetY: lbl.y + 6,
      elementId: lbl.id,
      actionLabel: "Writing text",
    });
  });

  // Connectors strictly after all nodes exist.
  compiled.connectorElements.forEach((conn, idx) => {
    const startX = conn.x;
    const startY = conn.y;
    const pts = "points" in conn && Array.isArray(conn.points) ? (conn.points as number[][]) : [[0, 0], [40, 40]];
    const endPt = pts[pts.length - 1] ?? [0, 0];
    const endX = startX + (endPt[0] ?? 0);
    const endY = startY + (endPt[1] ?? 0);

    if (prefs.style === "cursor" && prefs.cursorVisible) {
      steps.push({
        kind: "move-cursor",
        durationMs: adaptiveMs(350, 650, idx, speed),
        targetX: startX + 8,
        targetY: startY + 8,
        actionLabel: "Routing",
      });
    }

    steps.push({
      kind: "draw-connector",
      durationMs: prefs.connectorAnimation ? adaptiveMs(250, 400, idx, speed) : 0,
      targetX: endX + 10,
      targetY: endY + 10,
      elementId: conn.id,
      actionLabel: "Connecting",
    });

    const edgeLbl = labelByContainer.get(conn.id);
    steps.push({
      kind: "reveal-arrowhead",
      durationMs: prefs.textReveal && edgeLbl ? adaptiveMs(150, 250, idx, speed) : 40,
      targetX: endX + 10,
      targetY: endY + 10,
      elementId: edgeLbl?.id ?? conn.id,
      actionLabel: "Finishing edge",
    });
  });

  return steps;
}

export interface ConstructionControllerCallbacks {
  onApplyElements: (elements: ExcalidrawElement[]) => void;
  onRemoveElements: (ids: string[]) => void;
  onCursorUpdate: (cursor: AICursorState) => void;
  onStatusChange: (status: ConstructionStatus, actionLabel?: string) => void;
  onAwarenessBroadcast?: (cursor: { x: number; y: number; action: string } | null) => void;
}

export class AIConstructionController {
  private readonly steps: TimelineStep[];
  private readonly elementMap: Map<string, ExcalidrawElement>;
  private readonly constructedIds = new Set<string>();
  private status: ConstructionStatus = "idle";
  private stepIndex = 0;
  private stepElapsed = 0;
  private lastTickAt = 0;
  private rafId: number | null = null;
  private lastAwarenessAt = 0;
  private cursorX = 160;
  private cursorY = 140;
  private startCursorX = 160;
  private startCursorY = 140;

  constructor(
    private readonly compiled: CompiledDiagramBatches,
    private readonly prefs: AIConstructionPreferences,
    private readonly reducedMotion: boolean,
    private readonly callbacks: ConstructionControllerCallbacks,
  ) {
    this.elementMap = new Map(compiled.allElements.map((el) => [el.id, el]));
    this.steps = buildConstructionTimeline(compiled, prefs);
    if (this.steps.length > 0) {
      this.cursorX = this.steps[0].targetX;
      this.cursorY = this.steps[0].targetY;
      this.startCursorX = this.cursorX;
      this.startCursorY = this.cursorY;
    }
  }

  getStatus(): ConstructionStatus {
    return this.status;
  }

  getElementIds(): string[] {
    return this.compiled.allElements.map((e) => e.id);
  }

  start(): void {
    if (this.status === "cancelled") return;
    if (this.prefs.style === "instant" || this.reducedMotion || this.steps.length === 0) {
      this.finishAllImmediately();
      return;
    }
    this.status = "running";
    this.callbacks.onStatusChange("running", this.steps[0]?.actionLabel);
    this.scheduleNextFrame();
  }

  pause(): void {
    if (this.status !== "running") return;
    this.status = "paused";
    this.clearFrame();
    this.callbacks.onStatusChange("paused", "Paused");
  }

  resume(): void {
    if (this.status !== "paused") return;
    this.status = "running";
    this.lastTickAt = performance.now();
    this.callbacks.onStatusChange("running", this.steps[this.stepIndex]?.actionLabel);
    this.scheduleNextFrame();
  }

  skip(): void {
    if (this.status === "cancelled" || this.status === "completed") return;
    this.clearFrame();
    this.finishAllImmediately();
  }

  cancel(): void {
    if (this.status === "cancelled") return;
    this.status = "cancelled";
    this.clearFrame();
    this.hideCursor();
    this.callbacks.onStatusChange("cancelled");
  }

  replay(): void {
    this.clearFrame();
    const ids = this.getElementIds();
    if (ids.length > 0) this.callbacks.onRemoveElements(ids);
    this.constructedIds.clear();
    this.stepIndex = 0;
    this.stepElapsed = 0;
    this.status = "idle";
    this.start();
  }

  private finishAllImmediately(): void {
    this.constructedIds.clear();
    for (const el of this.compiled.allElements) this.constructedIds.add(el.id);
    this.callbacks.onApplyElements(this.compiled.allElements);
    this.hideCursor();
    this.status = "completed";
    this.callbacks.onStatusChange("completed");
  }

  private hideCursor(): void {
    this.callbacks.onCursorUpdate({ visible: false, x: this.cursorX, y: this.cursorY, action: "" });
    this.callbacks.onAwarenessBroadcast?.(null);
  }

  private clearFrame(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private scheduleNextFrame(): void {
    if (this.status !== "running") return;
    this.lastTickAt = performance.now();
    if (typeof requestAnimationFrame === "function") {
      this.rafId = requestAnimationFrame((now) => this.tick(now));
    } else {
      this.finishAllImmediately();
    }
  }

  private tick(now: number): void {
    if (this.status !== "running") return;
    const dt = Math.max(0, Math.min(now - this.lastTickAt, 100));
    this.lastTickAt = now;
    this.stepElapsed += dt;

    while (this.stepIndex < this.steps.length) {
      const step = this.steps[this.stepIndex];
      const duration = Math.max(step.durationMs, 1);
      const progress = Math.min(1, this.stepElapsed / duration);

      this.applyStepProgress(step, progress, now);

      if (progress < 1) {
        this.scheduleNextFrame();
        return;
      }

      // Step completed; advance to next.
      this.stepIndex += 1;
      this.stepElapsed = 0;
      this.startCursorX = this.cursorX;
      this.startCursorY = this.cursorY;
      if (this.stepIndex < this.steps.length) {
        this.callbacks.onStatusChange("running", this.steps[this.stepIndex].actionLabel);
      }
    }

    // All steps complete.
    this.hideCursor();
    this.status = "completed";
    this.callbacks.onStatusChange("completed");
  }

  private applyStepProgress(step: TimelineStep, progress: number, now: number): void {
    // Ease-out cubic for smooth, non-robotic motion.
    const eased = 1 - Math.pow(1 - progress, 3);
    if (step.kind === "move-cursor" || step.kind === "draw-connector") {
      this.cursorX = this.startCursorX + (step.targetX - this.startCursorX) * eased;
      this.cursorY = this.startCursorY + (step.targetY - this.startCursorY) * eased;
    } else {
      this.cursorX = step.targetX;
      this.cursorY = step.targetY;
    }

    const showCursor = this.prefs.style === "cursor" && this.prefs.cursorVisible;
    this.callbacks.onCursorUpdate({
      visible: showCursor,
      x: this.cursorX,
      y: this.cursorY,
      action: step.actionLabel,
    });

    // Throttled Yjs Awareness broadcast (~120ms, never every frame).
    if (showCursor && now - this.lastAwarenessAt >= 120) {
      this.lastAwarenessAt = now;
      this.callbacks.onAwarenessBroadcast?.({
        x: Math.round(this.cursorX),
        y: Math.round(this.cursorY),
        action: step.actionLabel,
      });
    }

    if (step.elementId && (step.kind === "draw-node" || step.kind === "reveal-label" || step.kind === "draw-connector" || step.kind === "reveal-arrowhead")) {
      const targetEl = this.elementMap.get(step.elementId);
      if (!targetEl) return;
      this.constructedIds.add(targetEl.id);

      const snapshot: ExcalidrawElement[] = [];
      for (const id of this.constructedIds) {
        const el = this.elementMap.get(id);
        if (!el) continue;
        if (id === targetEl.id && progress < 1) {
          if (step.kind === "draw-connector" && "points" in el && Array.isArray(el.points)) {
            const pts = el.points as number[][];
            const end = pts[pts.length - 1] ?? [0, 0];
            snapshot.push({
              ...el,
              points: [
                [0, 0],
                [end[0] * eased, end[1] * eased],
              ],
              endArrowhead: null,
            } as unknown as ExcalidrawElement);
          } else {
            snapshot.push({
              ...el,
              opacity: Math.max(20, Math.round((el.opacity ?? 100) * eased)),
            } as ExcalidrawElement);
          }
        } else {
          snapshot.push(el);
        }
      }
      this.callbacks.onApplyElements(snapshot);
    }
  }
}
