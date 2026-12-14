"use client";

/**
 * Runs AI generations for the board and registers the controls the AI bar
 * and Pip use (send, pause, resume, skip, cancel, replay, undo).
 *
 * Diagram mode runs A's engine (§7): generateDiagram → layoutDiagram (ELK) →
 * placeDiagram → toCanvasElements. While the model writes, createDraft shows
 * each card as it arrives and then glides them into the final layout;
 * animateInsert draws the rest (Replay, instant and reduced motion). The other modes
 * (flowchart, mindmap, illustration, explain, expand) stream through
 * StreamingConstructionSession. Both paths report through one typed
 * GenerationEmitter that the composer store forwards to Pip.
 */
import { useEffect, useMemo, useRef } from "react";
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import { buildAgentContext } from "@sketchdoc/core/context";
import {
  animateInsert,
  createDraft,
  createFixtureTransport,
  createGeminiTransport,
  createGenerationEmitter,
  DiagramGenerationError,
  generateDiagram,
  layoutDiagram,
  placeDiagram,
  prepareReplay,
  toCanvasElements,
  type GenerationEmitter,
  type InsertSession,
  type ModelTransport,
  type RenderedDiagram,
} from "@sketchdoc/ai/diagram";
import { AIProviderError, streamStructuredDiagram } from "@sketchdoc/ai/providers";
import { summarizeElementsForAI } from "@sketchdoc/ai/compiler";
import { createDiagramId, findAvailableDiagramOrigin } from "@sketchdoc/ai/diagram-placement";
import { resolveModelForQuality } from "@sketchdoc/ai/config";
import type { AICursorState } from "@sketchdoc/ai/construction-controller";
import type { AIGenerationMode } from "@sketchdoc/ai/schema";
import { StreamingConstructionSession } from "@sketchdoc/ai/streaming-session";
import { preloadElk } from "@sketchdoc/ai/elk";
import { GenerationMetricsTracker } from "@sketchdoc/ai/perf-metrics";
import type { CanvasHandle } from "@sketchdoc/canvas-kit/handle";
import { toDiagramPort } from "@sketchdoc/canvas-kit/diagram-port";
import { useLabels } from "@sketchdoc/ui/labels";
import { canvasTheme } from "@sketchdoc/ui/tokens";
import { useProfile } from "@/features/profile/store";
import { isReducedMotionActive } from "@/ai/construction-prefs";
import { COMPOSER_PROVIDER, useComposer, type PromptAttachment, type RunStats } from "./store";
import { OUTPUTS } from "./outputs";
import { classifyGenerationError } from "./errors";

/** Per-card pacing, slow enough for Pip to reach each card. */
const SPEED_STEP_MS = { slow: 700, normal: 420, fast: 180 } as const;
/** The same while cards stream in: mostly the model sets the pace. */
const STREAM_STEP_MS = { slow: 350, normal: 120, fast: 50 } as const;

/** How long Gemini may send nothing before another model takes over. Detailed runs and files need more thinking first. */
const stallMsFor = (quality: "fast" | "detailed", attachments: number) => (quality === "detailed" ? 45_000 : attachments ? 25_000 : 6_000);

/**
 * Test hook: when `window.__sketchdocDiagramFixture` holds canned model
 * responses, the diagram engine replays them instead of calling Gemini
 * (createFixtureTransport; used by the E2E suite, ADR-020).
 */
function fixtureTransport(): ModelTransport | null {
  // Compiled out unless the E2E build sets NEXT_PUBLIC_E2E=1.
  if (process.env.NEXT_PUBLIC_E2E !== "1") return null;
  const f = (globalThis as { __sketchdocDiagramFixture?: unknown }).__sketchdocDiagramFixture;
  return Array.isArray(f) && f.length > 0 ? createFixtureTransport(f.map(String)) : null;
}

/** What pause / resume / skip / cancel drive: the v2 insert or a streaming session. */
interface PlayableSession {
  pause(): void;
  resume(): void;
  skip(): void;
  cancel(): void;
}

export interface GenerationRunnerDeps {
  /** The editor's canvas handle (the runner lives above CanvasHandleProvider). */
  handle: CanvasHandle | null;
  selectedElements: readonly CanvasElement[];
  existingElements: readonly CanvasElement[];
  onUpsertElements: (elements: CanvasElement[]) => void;
  onCommitElements: (elements: CanvasElement[]) => void;
  /** Recovery snapshot + undo checkpoint before a streaming run mutates the canvas. */
  onBeforeAiMutate: () => void;
  onRemoveElementsById: (ids: string[]) => void;
  onCursorUpdate: (cursor: AICursorState) => void;
  onAwarenessBroadcast?: (cursor: { x: number; y: number; action: string } | null) => void;
}

const isAbort = (err: unknown) =>
  (err instanceof DiagramGenerationError && err.code === "ABORTED") ||
  (err instanceof AIProviderError && err.code === "ABORTED") ||
  (err instanceof DOMException && err.name === "AbortError");

const statsOf = (m: GenerationMetricsTracker): RunStats => {
  const snap = m.finish();
  return { firstCardMs: snap.time_to_first_visible_node, totalMs: snap.total_generation_time ?? 0 };
};

export function useGenerationRunner(deps: GenerationRunnerDeps): void {
  const { handle } = deps;
  const port = useMemo(() => (handle ? toDiagramPort(handle) : null), [handle]);
  const labels = useLabels();
  const profile = useProfile((s) => s.profile);

  // Latest values for the long-lived controls below.
  const live = useRef({ deps, handle, port, boardMode: labels.mode, profile });
  useEffect(() => {
    live.current = { deps, handle, port, boardMode: labels.mode, profile };
  });

  const abortRef = useRef<AbortController | null>(null);
  const sessionRef = useRef<PlayableSession | null>(null);
  /** Detaches the current run's emitter from the store. */
  const unbindRef = useRef<(() => void) | null>(null);
  /** Last diagram render, so Replay re-animates it without another model call. */
  const lastRenderRef = useRef<RenderedDiagram | null>(null);

  useEffect(() => {
    const store = useComposer;

    const beginRun = (): GenerationEmitter => {
      abortRef.current?.abort();
      sessionRef.current?.cancel();
      unbindRef.current?.();
      const emitter = createGenerationEmitter();
      unbindRef.current = store.getState().bindRun(emitter);
      return emitter;
    };

    const endRun = () => {
      unbindRef.current?.();
      unbindRef.current = null;
    };

    /** Draws a rendered diagram (fresh run or Replay) through animateInsert. */
    const play = (
      rendered: RenderedDiagram,
      emitter: GenerationEmitter,
      metrics: GenerationMetricsTracker | null,
      onFinished: (ids: string[], stats: RunStats | null) => void,
    ) => {
      const { port: p } = live.current;
      if (!p) return;
      const prefs = store.getState().prefs;
      const session: InsertSession = animateInsert(p, rendered, {
        instant: prefs.style === "instant" || isReducedMotionActive(prefs),
        stepMs: SPEED_STEP_MS[prefs.speed] ?? SPEED_STEP_MS.normal,
        undoLabel: "SketchDoc diagram",
        onFirstCard: () => metrics?.markFirstVisibleNode(),
        events: emitter.emit,
      });
      sessionRef.current = session;
      void session.done.then((result) => {
        if (sessionRef.current !== session) return;
        sessionRef.current = null;
        if (result.status === "completed") {
          const stats = metrics ? statsOf(metrics) : null;
          onFinished(result.ids, stats);
          emitter.emit.onDone({
            firstCardMs: stats?.firstCardMs ?? null,
            totalMs: stats?.totalMs ?? 0,
            cards: rendered.steps.filter((s) => s.kind === "node").length,
          });
        } else {
          store.getState().endCancelled(result.ids);
        }
        endRun();
      });
    };

    const runDiagram = async (prompt: string, attachments: readonly PromptAttachment[], emitter: GenerationEmitter, abort: AbortController) => {
      const { port: p, handle: h, boardMode, profile: prof } = live.current;
      if (!p) throw new Error("The board is still loading. Try again in a moment.");
      const s = store.getState();
      const transport =
        fixtureTransport() ??
        createGeminiTransport({ apiKey: s.apiKey, model: resolveModelForQuality(COMPOSER_PROVIDER, s.model, s.quality), stallMs: stallMsFor(s.quality, attachments.length) });
      const metrics = new GenerationMetricsTracker();
      // Fetch the layout engine while the model writes, so drawing doesn't wait for it.
      preloadElk();
      // The run is one undo step (toDiagramPort); just clear the selection.
      h?.select([]);
      const context = buildAgentContext({ board: { mode: boardMode }, profile: prof });
      const output = OUTPUTS[s.output];
      const finished = (ids: string[], stats: RunStats | null) => store.getState().setLastRun({ prompt, mode: "diagram", ids, stats });

      const draft = createDraft(p, {
        theme: canvasTheme.light,
        stepMs: STREAM_STEP_MS[s.prefs.speed] ?? STREAM_STEP_MS.normal,
        undoLabel: "SketchDoc diagram",
        onFirstCard: () => metrics.markFirstVisibleNode(),
        events: emitter.emit,
      });
      const still = s.prefs.style === "instant" || isReducedMotionActive(s.prefs);
      const session: PlayableSession = {
        ...draft,
        cancel: () => {
          const ids = draft.cancel();
          if (!ids.length) return;
          // Undo can take the kept cards away; there is nothing complete to replay.
          lastRenderRef.current = null;
          finished(ids, null);
        },
      };
      sessionRef.current = session;
      const release = () => {
        if (sessionRef.current === session) sessionRef.current = null;
      };

      try {
        const { diagram } = await generateDiagram(prompt, context, {
          transport,
          // Streamed even when nothing moves, so a silent model is noticed early.
          onPartial: still ? () => {} : draft.update,
          quality: s.quality,
          signal: abort.signal,
          ...(output.kind ? { kind: output.kind } : {}),
          ...(output.hint ? { formatHint: output.hint } : {}),
          ...(attachments.length ? { attachments: attachments.map(({ name, mimeType, data }) => ({ name, mimeType, data })) } : {}),
        });
        metrics.markModelCompleted();
        if (abort.signal.aborted) throw new DiagramGenerationError("ABORTED", "Generation cancelled.");

        const t0 = performance.now();
        const graph = placeDiagram(await layoutDiagram(diagram), draft.sceneWithoutDraft(), p.getViewport());
        metrics.addLayoutTime(performance.now() - t0);
        if (abort.signal.aborted) throw new DiagramGenerationError("ABORTED", "Generation cancelled.");
        const rendered = toCanvasElements(graph, canvasTheme.light);
        const cards = rendered.steps.filter((st) => st.kind === "node").length;
        lastRenderRef.current = rendered;
        emitter.emit.onModelResponse({ cards });
        if (draft.drawn === 0) {
          // Nothing streamed: draw it step by step.
          draft.discard();
          play(rendered, emitter, metrics, finished);
          return;
        }
        const result = await draft.settle(rendered);
        if (result.status === "cancelled") throw new DiagramGenerationError("ABORTED", "Generation cancelled.");
        release();
        const stats = statsOf(metrics);
        finished(result.ids, stats);
        emitter.emit.onDone({ ...stats, cards });
        endRun();
      } catch (err) {
        // Stop keeps the cards already drawn; a failed answer leaves nothing behind.
        if (abort.signal.aborted) session.cancel();
        else draft.discard();
        release();
        throw err;
      }
    };

    const runStreaming = async (prompt: string, mode: AIGenerationMode, emitter: GenerationEmitter, abort: AbortController) => {
      const { deps: d } = live.current;
      const s = store.getState();
      const isCreation = mode === "diagram" || mode === "flowchart" || mode === "mindmap" || mode === "illustration";
      // Recovery snapshot and undo checkpoint before any AI canvas mutation.
      d.onBeforeAiMutate();
      const metrics = new GenerationMetricsTracker();
      lastRenderRef.current = null;
      let paused = false;
      let responded = false;
      const session = new StreamingConstructionSession(
        mode,
        s.prefs,
        isReducedMotionActive(s.prefs),
        {
          onUpsertElements: (batch) => live.current.deps.onUpsertElements(batch),
          onCommitElements: (batch) => live.current.deps.onCommitElements(batch),
          onRemoveElements: (ids) => live.current.deps.onRemoveElementsById(ids),
          onCursorUpdate: (c) => live.current.deps.onCursorUpdate(c),
          onAwarenessBroadcast: (c) => live.current.deps.onAwarenessBroadcast?.(c),
          onStatusChange: (status) => {
            if (status === "paused" && !paused) {
              paused = true;
              emitter.emit.onPause();
            } else if (status === "running" && paused) {
              paused = false;
              emitter.emit.onResume();
            } else if (status === "completed") {
              if (sessionRef.current === session) sessionRef.current = null;
              const stats = statsOf(metrics);
              store.getState().setLastRun({ prompt, mode, ids: session.getConstructedIds(), stats });
              emitter.emit.onDone({ ...stats, cards: session.getConstructedIds().length });
              endRun();
            } else if (status === "cancelled") {
              if (sessionRef.current === session) sessionRef.current = null;
              store.getState().endCancelled(session.getConstructedIds());
              endRun();
            }
          },
        },
        {
          qualityMode: s.quality,
          metrics,
          origin: isCreation ? findAvailableDiagramOrigin(d.existingElements) : undefined,
          diagramId: createDiagramId(),
        },
      );
      sessionRef.current = session;
      try {
        await streamStructuredDiagram(
          {
            provider: COMPOSER_PROVIDER,
            apiKey: s.apiKey,
            model: resolveModelForQuality(COMPOSER_PROVIDER, s.model, s.quality),
            mode,
            qualityMode: s.quality,
            prompt: prompt || "Explain the selected boxes.",
            contextSummary: !isCreation && d.selectedElements.length > 0 ? summarizeElementsForAI(d.selectedElements) : undefined,
            signal: abort.signal,
            metrics,
          },
          (event) => {
            if (!responded) {
              responded = true;
              emitter.emit.onModelResponse({ cards: 0 });
            }
            session.enqueueEvent(event);
          },
        );
        session.markStreamCompleted();
      } catch (err) {
        // Keep valid objects already drawn before the failure.
        session.cancel();
        throw err;
      }
    };

    const send = () => {
      const s = store.getState();
      if (s.busy) return;
      const prompt = s.prompt.trim();
      if (!prompt && s.mode !== "explain") {
        s.requestFocus();
        return;
      }
      if (!s.apiKey) {
        s.openKeyMode({ pendingSend: true });
        return;
      }
      const emitter = beginRun();
      const abort = new AbortController();
      abortRef.current = abort;
      const mode = s.mode;
      // The prompt leaves the input; "Edit prompt" brings it back.
      const attachments = s.attachments;
      store.setState({ prompt: "", mode: "diagram", attachments: [], runPrompt: prompt });
      store.getState().setLastRun(s.lastRun ? { ...s.lastRun, ids: [] } : null);
      emitter.emit.onStart({ replay: false });
      const run = mode === "diagram" ? runDiagram(prompt, attachments, emitter, abort) : runStreaming(prompt, mode, emitter, abort);
      void run.catch((err: unknown) => {
        sessionRef.current?.cancel();
        if (isAbort(err) || abort.signal.aborted) {
          store.getState().endCancelled([]);
          // Cards were kept: the action row has "Edit prompt". Otherwise give the prompt back.
          if (!store.getState().prompt && !store.getState().lastRun?.ids.length) store.setState({ prompt, attachments });
          endRun();
          return;
        }
        if (classifyGenerationError(err) === "other") console.warn("[ai] generation failed", err);
        // Keep the prompt so Enter retries.
        if (!store.getState().prompt) store.setState({ prompt, mode, attachments });
        emitter.emit.onError(err);
        endRun();
      });
    };

    const cancel = () => {
      abortRef.current?.abort();
      sessionRef.current?.cancel();
      store.getState().setConfirmStop(false);
    };

    const replay = () => {
      const s = store.getState();
      const last = lastRenderRef.current;
      const { port: p } = live.current;
      if (s.busy || !s.lastRun) return;
      if (!last || !p || s.lastRun.mode !== "diagram" || s.lastRun.ids.length === 0) {
        // Streaming runs cannot be replayed from memory: run the prompt again.
        if (s.lastRun.ids.length) live.current.deps.onRemoveElementsById(s.lastRun.ids);
        store.setState({ prompt: s.lastRun.prompt, mode: s.lastRun.mode });
        send();
        return;
      }
      const emitter = beginRun();
      const run = s.lastRun;
      // Hide the current drawing (no undo entry), then draw it again.
      p.removeElements(last.elements.map((el) => el.id));
      store.setState({ runPrompt: run.prompt });
      emitter.emit.onStart({ replay: true });
      emitter.emit.onModelResponse({ cards: last.steps.filter((st) => st.kind === "node").length });
      play(prepareReplay(last, p.getSceneElements()), emitter, null, (ids) => store.getState().setLastRun({ ...run, ids }));
    };

    const undo = () => {
      const s = store.getState();
      abortRef.current?.abort();
      sessionRef.current?.cancel();
      const ids = s.lastRun?.ids ?? [];
      if (ids.length === 0) return;
      const { handle: h, deps: d } = live.current;
      if (h && lastRenderRef.current) h.removeElements(ids);
      else d.onRemoveElementsById(ids);
      s.setLastRun(s.lastRun ? { ...s.lastRun, ids: [] } : null);
    };

    store.getState().setControls({
      send,
      pause: () => sessionRef.current?.pause(),
      resume: () => sessionRef.current?.resume(),
      skip: () => sessionRef.current?.skip(),
      cancel,
      replay,
      undo,
    });

    return () => {
      abortRef.current?.abort();
      sessionRef.current?.cancel();
      unbindRef.current?.();
      store.getState().setControls(null);
    };
  }, []);
}
