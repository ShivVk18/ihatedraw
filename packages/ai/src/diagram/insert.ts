/**
 * Draws a rendered diagram onto the canvas step by step (§7 motion):
 * skeletons for every card at once and one camera fit to the whole area,
 * then groups and decorations, cards at ~80 ms each, edges at half that.
 * The camera follows a card only when it leaves the viewport. At the end
 * the final elements are committed as ONE undo step and the camera fits.
 *
 * All canvas access goes through DiagramCanvasPort (ADR-011).
 */
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import type { DiagramCanvasPort } from "@sketchdoc/core/canvas-port";
import type { GenerationEvents, SceneRect } from "./events";
import type { RenderedDiagram, RenderStep } from "./render";

export const DIAGRAM_STEP_MS = 80;

export type InsertStatus = "running" | "paused" | "completed" | "cancelled";

export interface AnimateInsertOptions {
  /** Per card; edges take half. Default 80. */
  stepMs?: number;
  /** Reduced motion / "instant" style: commit at once and fit. */
  instant?: boolean;
  /** Camera follows a card that leaves the viewport. Default true. */
  follow?: boolean;
  /** Undo history label. Default "AI diagram". */
  undoLabel?: string;
  onStatus?(status: InsertStatus, stepLabel?: string): void;
  onFirstCard?(): void;
  /** Card and playback events for the mascot / progress UI (see ./events). */
  events?: Partial<Pick<GenerationEvents, "onCardStart" | "onCardDone" | "onPause" | "onResume">>;
}

export interface InsertResult {
  status: "completed" | "cancelled";
  /** Ids now on the canvas from this run. */
  ids: string[];
}

export interface InsertSession {
  readonly status: InsertStatus;
  pause(): void;
  resume(): void;
  /** Finish at once. */
  skip(): void;
  /** Stop; keeps what was drawn (one undo step) and removes the placeholders. */
  cancel(): void;
  readonly done: Promise<InsertResult>;
}

export const FIT = { fitToViewport: true, viewportZoomFactor: 0.9, minZoom: 0.45, maxZoom: 1, animate: true, duration: 400 } as const;

export function animateInsert(canvas: DiagramCanvasPort, rendered: RenderedDiagram, opts: AnimateInsertOptions = {}): InsertSession {
  const stepMs = opts.stepMs ?? DIAGRAM_STEP_MS;
  const label = opts.undoLabel ?? "AI diagram";
  const byId = new Map(rendered.elements.map((el) => [el.id, el]));
  const steps: RenderStep[] = rendered.steps;
  const drawn = new Set<string>();
  const liveSkeletons = new Set<string>();
  let index = 0;
  let status: InsertStatus = "running";
  let timer: ReturnType<typeof setTimeout> | null = null;
  let firstCard = false;
  const totalCards = steps.filter((s) => s.kind === "node").length;
  let cardIndex = 0;
  /** The card being drawn, closed out (onCardDone) when the next step runs or the run ends. */
  let openCard: string | null = null;
  const closeCard = () => {
    if (openCard === null) return;
    opts.events?.onCardDone?.(openCard, { index: cardIndex, total: totalCards });
    openCard = null;
  };
  let resolve!: (r: InsertResult) => void;
  const done = new Promise<InsertResult>((r) => (resolve = r));

  const setStatus = (s: InsertStatus, stepLabel?: string) => {
    status = s;
    opts.onStatus?.(s, stepLabel);
  };

  const finish = (final: "completed" | "cancelled") => {
    if (timer) clearTimeout(timer);
    timer = null;
    closeCard();
    if (liveSkeletons.size) canvas.removeElements([...liveSkeletons]);
    liveSkeletons.clear();
    const els: CanvasElement[] = final === "completed" ? rendered.elements : rendered.elements.filter((el) => drawn.has(el.id));
    if (els.length) {
      canvas.commitElements(els, { label });
      canvas.scrollToContent(els, { ...FIT, fitToContent: true });
    }
    canvas.setAgentPresence?.(null);
    setStatus(final);
    resolve({ status: final, ids: els.map((e) => e.id) });
  };

  const inView = (p: { x: number; y: number }) => {
    const v = canvas.getViewport();
    return p.x >= v.x && p.x <= v.x + v.width && p.y >= v.y && p.y <= v.y + v.height;
  };

  const runStep = () => {
    timer = null;
    if (status !== "running") return;
    const step = steps[index];
    if (!step) {
      finish("completed");
      return;
    }
    index += 1;
    closeCard();
    const els = step.elementIds.map((id) => byId.get(id)).filter((el): el is CanvasElement => !!el);
    canvas.upsertElements(els);
    for (const el of els) drawn.add(el.id);
    if (step.replaces.length) {
      canvas.removeElements(step.replaces);
      for (const id of step.replaces) liveSkeletons.delete(id);
    }
    canvas.setAgentPresence?.({ x: step.focus.x, y: step.focus.y, action: step.label });
    if ((opts.follow ?? true) && step.kind === "node" && !inView(step.focus)) {
      canvas.scrollToContent(els, { animate: true, duration: 250 });
    }
    if (step.kind === "node") {
      if (!firstCard) {
        firstCard = true;
        opts.onFirstCard?.();
      }
      cardIndex += 1;
      const card = cardOf(els);
      if (card) {
        openCard = card.id;
        opts.events?.onCardStart?.(card.id, rectOf(card), { index: cardIndex, total: totalCards });
      }
    }
    opts.onStatus?.("running", step.label);
    timer = setTimeout(runStep, step.kind === "edge" ? Math.round(stepMs / 2) : stepMs);
  };

  if (opts.instant) {
    // Microtask so callers can attach to `done` and see the status change.
    queueMicrotask(() => finish("completed"));
  } else {
    setStatus("running");
    canvas.upsertElements(rendered.skeletons);
    for (const s of rendered.skeletons) liveSkeletons.add(s.id);
    canvas.scrollToContent(rendered.skeletons, FIT);
    timer = setTimeout(runStep, stepMs);
  }

  return {
    get status() {
      return status;
    },
    pause() {
      if (status !== "running") return;
      if (timer) clearTimeout(timer);
      timer = null;
      setStatus("paused");
      opts.events?.onPause?.();
    },
    resume() {
      if (status !== "paused") return;
      setStatus("running");
      opts.events?.onResume?.();
      timer = setTimeout(runStep, stepMs);
    },
    skip() {
      if (status === "running" || status === "paused") finish("completed");
    },
    cancel() {
      if (status === "running" || status === "paused") finish("cancelled");
    },
    done,
  };
}

/** The card itself in a node step: its largest non-text element. */
export function cardOf(els: readonly CanvasElement[]): CanvasElement | undefined {
  let best: CanvasElement | undefined;
  for (const el of els) {
    if (el.type === "text") continue;
    if (!best || el.width * el.height > best.width * best.height) best = el;
  }
  return best;
}

export function rectOf(el: CanvasElement): SceneRect {
  return { x: el.x, y: el.y, width: el.width, height: el.height };
}

/**
 * For Replay: copies a render with versions above whatever the scene has for
 * the same ids, so redrawing over tombstones or edits is a real change.
 */
export function prepareReplay(rendered: RenderedDiagram, scene: readonly CanvasElement[]): RenderedDiagram {
  const ids = new Set([...rendered.elements, ...rendered.skeletons].map((e) => e.id));
  const current = Math.max(0, ...scene.filter((el) => ids.has(el.id)).map((el) => el.version));
  const bump = (el: CanvasElement): CanvasElement => ({ ...el, version: current + 2, versionNonce: el.versionNonce + 1, isDeleted: false, updated: Date.now() });
  return { ...rendered, elements: rendered.elements.map(bump), skeletons: rendered.skeletons.map(bump) };
}
