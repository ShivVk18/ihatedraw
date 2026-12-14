/**
 * Shows cards while the model is still writing. Each card is drawn as soon as
 * it is complete, in a simple provisional arrangement (a column per group).
 * When the answer ends and the real layout is known, `settle` glides the cards
 * into place, swaps them for the final elements and commits ONE undo step.
 *
 * The swap matters: elements keep the stacking place they were first added at
 * (here and for collaborators), so reused cards would end up behind their
 * group boxes, which only arrive at the end.
 */
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import type { CanvasTheme } from "@sketchdoc/core/canvas-theme";
import { DEFAULT_CANVAS_THEME } from "@sketchdoc/core/canvas-theme";
import type { DiagramCanvasPort } from "@sketchdoc/core/canvas-port";
import type { GenerationEvents } from "./events";
import { FIT, cardOf, rectOf, type InsertResult } from "./insert";
import { GAP, makeCard } from "./layout-common";
import { placeDiagram } from "./layout";
import { CARD } from "./measure";
import { createDiagramId, toCanvasElements, type RenderedDiagram } from "./render";
import type { PartialDiagram } from "./repair";
import type { DiagramGraph, Point } from "./types";

const COLUMNS = 4;
const GLIDE_MS = 350;
const FRAME_MS = 32;

export interface DraftOptions {
  theme?: CanvasTheme;
  /** Least time between two cards, when they arrive faster than that. Default 120. */
  stepMs?: number;
  /** Undo history label. Default "AI diagram". */
  undoLabel?: string;
  onFirstCard?(): void;
  /** `total` is 0 while the model is still writing: nobody knows it yet. */
  events?: Partial<Pick<GenerationEvents, "onCardStart" | "onCardDone" | "onPause" | "onResume">>;
}

export interface DraftSession {
  /** Cards on the canvas now. */
  readonly drawn: number;
  /** What has arrived so far. Fewer or different cards than before: the model started over. */
  update(partial: PartialDiagram): void;
  /** The scene without the draft, for placing the final diagram. */
  sceneWithoutDraft(): CanvasElement[];
  /** Draws what is left, glides the cards into the final layout and commits. */
  settle(rendered: RenderedDiagram): Promise<InsertResult>;
  pause(): void;
  resume(): void;
  /** No more waiting between cards, and no glide. */
  skip(): void;
  /** Stop; keeps the cards drawn so far (one undo step). Returns their ids. */
  cancel(): string[];
  /** Stop and take the draft off the canvas (the run failed). */
  discard(): void;
}

export function createDraft(canvas: DiagramCanvasPort, opts: DraftOptions = {}): DraftSession {
  const theme = opts.theme ?? DEFAULT_CANVAS_THEME;
  const stepMs = opts.stepMs ?? 120;
  const label = opts.undoLabel ?? "AI diagram";
  const diagramId = createDiagramId();
  const agentRunId = `run_${diagramId}`;

  let partial: PartialDiagram | null = null;
  /** Drawn cards by node id, in draw order. */
  let cards = new Map<string, CanvasElement[]>();
  let columnBottom = new Map<number, number>();
  let origin: Point | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let status: "running" | "paused" | "ended" = "running";
  let skipping = false;
  let firstCard = false;
  let openCard: string | null = null;
  let finish: ((r: InsertResult) => void) | null = null;
  let final: RenderedDiagram | null = null;
  let version = 1;
  /** Set during the glide: jumps to its end. */
  let gliding: (() => void) | null = null;

  const total = () => (final ? (partial?.nodes.length ?? 0) : 0);
  const closeCard = () => {
    if (openCard) opts.events?.onCardDone?.(openCard, { index: cards.size, total: total() });
    openCard = null;
  };
  const stopTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const drawnElements = () => [...cards.values()].flat();

  const graphOf = (p: PartialDiagram, nodes: DiagramGraph["nodes"], bounds: DiagramGraph["bounds"]): DiagramGraph => ({
    diagram: { kind: p.kind, title: "", groups: p.groups, nodes: p.nodes, edges: [] },
    recipe: "layered",
    nodes,
    groups: [],
    edges: [],
    decorations: [],
    bounds,
    drawOrder: [],
  });

  const drawNext = (p: PartialDiagram) => {
    const node = p.nodes[cards.size]!;
    const card = makeCard(node, { kind: p.kind, title: "", groups: p.groups, nodes: p.nodes, edges: [] }, {}, theme);
    const columns = p.groups.length || COLUMNS;
    if (!origin) {
      // Room for a typical diagram; the final layout is placed on its own.
      const size = { x: 0, y: 0, width: columns * (CARD.maxWidth + GAP) - GAP, height: 480 };
      const spot = placeDiagram(graphOf(p, [], size), canvas.getSceneElements(), canvas.getViewport()).bounds;
      origin = { x: spot.x, y: spot.y };
      // Shows the whole area at once, so the camera stays still while cards arrive.
      canvas.scrollToContent([{ ...toCanvasElements(graphOf(p, [card], spot), theme, { diagramId }).elements[0]!, ...spot }], FIT);
    }
    const inGroup = p.groups.findIndex((g) => g.id === node.group);
    const column = p.groups.length ? (inGroup < 0 ? columns : inGroup) : cards.size % COLUMNS;
    card.x = origin.x + column * (CARD.maxWidth + GAP);
    card.y = origin.y + (columnBottom.get(column) ?? 0);
    columnBottom.set(column, card.y - origin.y + card.height + GAP);

    const els = toCanvasElements(graphOf(p, [card], card), theme, { diagramId, agentRunId }).elements.map((el) => ({ ...el, version }));
    closeCard();
    cards.set(node.id, els);
    canvas.upsertElements(els);
    const center = { x: card.x + card.width / 2, y: card.y + card.height / 2 };
    canvas.setAgentPresence?.({ ...center, action: `Drawing ${node.label}` });
    if (!firstCard) {
      firstCard = true;
      opts.onFirstCard?.();
    }
    const box = cardOf(els)!;
    openCard = box.id;
    opts.events?.onCardStart?.(box.id, rectOf(box), { index: cards.size, total: total() });
  };

  const pump = () => {
    if (status !== "running" || timer || !partial) return;
    if (cards.size < partial.nodes.length) {
      drawNext(partial);
      if (skipping) pump();
      else
        timer = setTimeout(() => {
          timer = null;
          pump();
        }, stepMs);
    } else if (final) glide(final);
  };

  const removeDraft = () => {
    if (cards.size) canvas.removeElements(drawnElements().map((el) => el.id));
    cards = new Map();
    columnBottom = new Map();
  };

  const glide = (rendered: RenderedDiagram) => {
    const target = new Map(rendered.elements.filter((el) => el.customData?.role === "node").map((el) => [el.customData!.specId, el]));
    const moves = [...cards].flatMap(([id, els]) => {
      const from = cardOf(els)!;
      const to = target.get(id);
      return to ? [{ els, to, dx: to.x - from.x, dy: to.y - from.y }] : [];
    });
    closeCard();
    canvas.setAgentPresence?.(null);

    const commit = () => {
      stopTimer();
      status = "ended";
      // The cards are already on screen: no second fade-in for them.
      const shown = new Set(moves.map((m) => m.to.id));
      const els = rendered.elements.map((el) =>
        shown.has(el.id) || (el.containerId && shown.has(el.containerId)) ? { ...el, customData: { ...el.customData, settled: true } } : el,
      );
      removeDraft();
      canvas.commitElements(els, { label });
      canvas.scrollToContent(els, { ...FIT, fitToContent: true });
      finish?.({ status: "completed", ids: els.map((el) => el.id) });
    };
    const frames = Math.round(GLIDE_MS / FRAME_MS);
    const frame = (i: number) => {
      timer = null;
      if (skipping || i > frames || moves.length === 0) return commit();
      const t = 1 - (1 - i / frames) ** 3;
      version += 1;
      canvas.upsertElements(moves.flatMap((m) => m.els.map((el) => ({ ...el, x: el.x + m.dx * t, y: el.y + m.dy * t, version }))));
      timer = setTimeout(() => frame(i + 1), FRAME_MS);
    };
    gliding = () => frame(frames + 1);
    if (!skipping) canvas.scrollToContent(rendered.elements, { ...FIT, duration: GLIDE_MS });
    frame(1);
  };
  const resume = () => {
    if (status !== "paused") return;
    status = "running";
    opts.events?.onResume?.();
    pump();
  };

  return {
    get drawn() {
      return cards.size;
    },
    update(next) {
      if (status === "ended" || final) return;
      const drawn = [...cards.keys()];
      if (drawn.some((id, i) => next.nodes[i]?.id !== id)) {
        openCard = null;
        removeDraft();
        version += 2;
      }
      partial = next;
      pump();
    },
    sceneWithoutDraft() {
      return canvas.getSceneElements().filter((el) => el.customData?.diagramId !== diagramId);
    },
    settle(rendered) {
      return new Promise((resolve) => {
        if (status === "ended") return resolve({ status: "cancelled", ids: [] });
        finish = resolve;
        final = rendered;
        pump();
      });
    },
    pause() {
      if (status !== "running" || gliding) return;
      stopTimer();
      status = "paused";
      opts.events?.onPause?.();
    },
    resume,
    skip() {
      if (status === "ended") return;
      skipping = true;
      stopTimer();
      if (status === "paused") resume();
      else if (gliding) gliding();
      else pump();
    },
    cancel() {
      if (status === "ended") return [];
      stopTimer();
      status = "ended";
      closeCard();
      const ids = new Set(drawnElements().map((el) => el.id));
      const els = canvas.getSceneElements().filter((el) => ids.has(el.id) && !el.isDeleted);
      if (els.length) canvas.commitElements(els, { label });
      canvas.setAgentPresence?.(null);
      finish?.({ status: "cancelled", ids: els.map((el) => el.id) });
      return els.map((el) => el.id);
    },
    discard() {
      if (status === "ended") return;
      stopTimer();
      status = "ended";
      removeDraft();
      canvas.setAgentPresence?.(null);
      finish?.({ status: "cancelled", ids: [] });
    },
  };
}
