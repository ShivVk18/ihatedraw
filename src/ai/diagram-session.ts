import type { CanvasElement } from "@/drawing/canvas-types";
import type { AICursorState, ConstructionStatus } from "./construction-controller";
import type { AIConstructionPreferences } from "./construction-prefs";
import type { RenderedDiagram } from "./render";

/* ===========================================================================
 * Step-by-step drawing for a rendered diagram (spec v2).
 *
 * 1. Faint skeleton boxes for every node appear at once (layout is done).
 * 2. Every ~80ms one step lands: groups first, then nodes in ELK layer order
 *    (each replaces its skeleton), then edges.
 * 3. On completion the final elements are committed and the camera fits.
 *
 * Pause / resume / skip / cancel work at any point. The session never makes a
 * model call, so Replay just runs a new session over the same render.
 * ========================================================================= */

export const DIAGRAM_STEP_MS = 80;

const SPEED_FACTOR: Record<AIConstructionPreferences["speed"], number> = {
  slow: 2,
  normal: 1,
  fast: 0.5,
};

export interface DiagramSessionCallbacks {
  /** Live, non-undoable scene update. */
  onUpsert: (elements: CanvasElement[]) => void;
  /** Final elements; the host fits the camera to them. */
  onCommit: (elements: CanvasElement[]) => void;
  /** Camera framing while drawing (the whole diagram area). */
  onFrame?: (elements: CanvasElement[]) => void;
  onCursor: (cursor: AICursorState) => void;
  onAwareness?: (cursor: { x: number; y: number; action: string } | null) => void;
  onStatus: (status: ConstructionStatus, label?: string) => void;
  onFirstNode?: () => void;
}

interface Step {
  label: string;
  elements: CanvasElement[];
  /** Skeleton ids this step replaces. */
  replaces: string[];
  focus: { x: number; y: number };
  isNode: boolean;
}

function centerOf(el: CanvasElement): { x: number; y: number } {
  return { x: el.x + el.width / 2, y: el.y + el.height / 2 };
}

/** Copies a render with bumped versions, so re-drawing over tombstones is a real change. */
export function cloneRenderForReplay(r: RenderedDiagram, bump: number): RenderedDiagram {
  const map = new Map<string, CanvasElement>();
  const c = (el: CanvasElement): CanvasElement => {
    const next = { ...el, version: el.version + bump, isDeleted: false, updated: Date.now() };
    map.set(el.id, next);
    return next;
  };
  const groups = r.groups.map((g) => ({ ...g, container: c(g.container), label: c(g.label) }));
  const nodes = r.nodes.map((n) => ({ ...n, card: c(n.card), texts: n.texts.map(c) }));
  const edges = r.edges.map((e) => ({ arrow: c(e.arrow), ...(e.label ? { label: c(e.label) } : {}) }));
  const skeletons = r.skeletons.map(c);
  return { ...r, groups, nodes, edges, skeletons, elements: r.elements.map((el) => map.get(el.id) ?? c(el)) };
}

export class DiagramDrawSession {
  private readonly steps: Step[];
  private readonly stepMs: number;
  private readonly instant: boolean;
  private readonly cursorOn: boolean;
  private index = 0;
  private status: ConstructionStatus = "idle";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly drawn = new Set<string>();
  private readonly liveSkeletons = new Set<string>();
  private firstNodeReported = false;

  constructor(
    private readonly rendered: RenderedDiagram,
    prefs: AIConstructionPreferences,
    reducedMotion: boolean,
    private readonly cb: DiagramSessionCallbacks,
  ) {
    this.stepMs = Math.round(DIAGRAM_STEP_MS * SPEED_FACTOR[prefs.speed]);
    this.instant = reducedMotion || prefs.style === "instant";
    this.cursorOn = prefs.style === "cursor" && prefs.cursorVisible && !reducedMotion;

    const steps: Step[] = [];
    for (const g of rendered.groups) {
      steps.push({
        label: `Grouping ${g.label.text ?? ""}`.trim(),
        elements: [g.container, g.label],
        replaces: [],
        focus: { x: g.container.x + 24, y: g.container.y + 20 },
        isNode: false,
      });
    }
    for (const n of rendered.nodes) {
      const label = n.texts.find((t) => t.customData?.role === "label")?.text ?? n.specId;
      steps.push({
        label: `Drawing ${label}`,
        elements: [n.card, ...n.texts],
        replaces: [n.skeletonId],
        focus: centerOf(n.card),
        isNode: true,
      });
    }
    for (const e of rendered.edges) {
      const pts = e.arrow.points ?? [[0, 0]];
      const last = pts[pts.length - 1]!;
      steps.push({
        label: "Connecting",
        elements: e.label ? [e.arrow, e.label] : [e.arrow],
        replaces: [],
        focus: { x: e.arrow.x + last[0], y: e.arrow.y + last[1] },
        isNode: false,
      });
    }
    this.steps = steps;
  }

  getStatus(): ConstructionStatus {
    return this.status;
  }

  /** Ids of final elements that are on the canvas now. */
  getDrawnIds(): string[] {
    return [...this.drawn];
  }

  getAllIds(): string[] {
    return this.rendered.elements.map((el) => el.id);
  }

  start(): void {
    if (this.status !== "idle") return;
    this.status = "running";
    this.cb.onStatus("running", "Laying out…");
    if (this.instant) {
      this.finish();
      return;
    }
    // Skeleton first: the whole diagram's footprint appears immediately.
    for (const s of this.rendered.skeletons) this.liveSkeletons.add(s.id);
    this.cb.onUpsert(this.rendered.skeletons);
    this.cb.onFrame?.(this.rendered.skeletons.concat(this.rendered.groups.map((g) => g.container)));
    this.schedule();
  }

  pause(): void {
    if (this.status !== "running") return;
    this.clearTimer();
    this.status = "paused";
    this.cb.onStatus("paused", "Paused");
  }

  resume(): void {
    if (this.status !== "paused") return;
    this.status = "running";
    this.cb.onStatus("running", this.steps[this.index]?.label);
    this.schedule();
  }

  /** Draws everything that is left immediately. */
  skip(): void {
    if (this.status !== "running" && this.status !== "paused") return;
    this.clearTimer();
    this.status = "running";
    this.finish();
  }

  /** Stops drawing; whatever is drawn stays, skeleton placeholders go. */
  cancel(): void {
    if (this.status === "completed" || this.status === "cancelled") return;
    this.clearTimer();
    this.removeSkeletons(this.liveSkeletons);
    this.hideCursor();
    this.status = "cancelled";
    this.cb.onStatus("cancelled");
  }

  private schedule(): void {
    this.clearTimer();
    this.timer = setTimeout(() => this.tick(), this.stepMs);
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private tick(): void {
    this.timer = null;
    if (this.status !== "running") return;
    const step = this.steps[this.index];
    if (!step) {
      this.finish();
      return;
    }
    this.index += 1;
    this.apply([step]);
    if (this.cursorOn) {
      const cursor = { visible: true, x: step.focus.x, y: step.focus.y, action: step.label };
      this.cb.onCursor(cursor);
      this.cb.onAwareness?.({ x: cursor.x, y: cursor.y, action: cursor.action });
    }
    this.cb.onStatus("running", step.label);
    this.schedule();
  }

  private apply(steps: Step[]): void {
    const batch: CanvasElement[] = [];
    const replaced: string[] = [];
    for (const s of steps) {
      for (const el of s.elements) {
        batch.push(el);
        this.drawn.add(el.id);
      }
      replaced.push(...s.replaces);
    }
    const skeletonGone = this.rendered.skeletons
      .filter((sk) => replaced.includes(sk.id) && this.liveSkeletons.has(sk.id))
      .map((sk) => {
        this.liveSkeletons.delete(sk.id);
        return { ...sk, isDeleted: true, version: sk.version + 1 };
      });
    if (batch.length + skeletonGone.length > 0) this.cb.onUpsert([...skeletonGone, ...batch]);
    if (!this.firstNodeReported && steps.some((s) => s.isNode)) {
      this.firstNodeReported = true;
      this.cb.onFirstNode?.();
    }
  }

  private removeSkeletons(ids: Set<string>): void {
    if (ids.size === 0) return;
    const gone = this.rendered.skeletons
      .filter((sk) => ids.has(sk.id))
      .map((sk) => ({ ...sk, isDeleted: true, version: sk.version + 1 }));
    ids.clear();
    this.cb.onUpsert(gone);
  }

  private hideCursor(): void {
    this.cb.onCursor({ visible: false, x: 0, y: 0, action: "" });
    this.cb.onAwareness?.(null);
  }

  private finish(): void {
    const rest = this.steps.slice(this.index);
    this.index = this.steps.length;
    if (rest.length > 0) this.apply(rest);
    this.removeSkeletons(this.liveSkeletons);
    this.hideCursor();
    this.cb.onCommit(this.rendered.elements);
    this.status = "completed";
    this.cb.onStatus("completed");
  }
}
