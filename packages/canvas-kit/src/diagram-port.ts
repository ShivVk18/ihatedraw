/**
 * `toDiagramPort` adapts a `CanvasHandle` to Agent A's `DiagramCanvasPort`
 * (ADR-011), which `animateInsert` drives:
 * - upsertElements → insert/update inside one open run transaction (no undo entry yet)
 * - commitElements → the same transaction, committed: one undo step for the run
 * - removeElements → outside history
 * - scrollToContent / getViewport → pass-through
 * - setAgentPresence → setAgentCursor + setAgentBusy
 */
import type { CanvasHandle, CanvasTransaction } from "./handle";
// TODO(agent/ai merge): import from "@outpost/core/canvas-port".
import type { DiagramCanvasPort } from "./canvas-port";

export type { DiagramCanvasPort } from "./canvas-port";

export function toDiagramPort(handle: CanvasHandle): DiagramCanvasPort {
  let run: CanvasTransaction | null = null;
  const ensureRun = (label: string) => {
    if (!run || run.state !== "open") run = handle.beginTransaction(label);
    return run;
  };

  return {
    getSceneElements: () => handle.getElements(),
    upsertElements: (elements) => {
      if (elements.length === 0) return;
      handle.insertElements(elements, { appear: "agent", transaction: ensureRun("AI diagram") });
    },
    commitElements: (elements, opts) => {
      const tx = ensureRun(opts.label);
      if (elements.length > 0) handle.insertElements(elements, { appear: "agent", transaction: tx });
      tx.commit();
      run = null;
    },
    removeElements: (ids) => {
      if (ids.length === 0) return;
      if (run && run.state === "open") handle.removeElements(ids, { transaction: run });
      else handle.removeElements(ids, { history: false });
    },
    scrollToContent: (target, opts) => {
      void handle.scrollToContent(target, {
        fitToContent: Boolean(opts?.fitToContent || opts?.fitToViewport),
        animate: opts?.animate ?? false,
        duration: opts?.duration,
        minZoom: opts?.minZoom,
        maxZoom: opts?.maxZoom,
      });
    },
    getViewport: () => {
      const v = handle.getViewport();
      return { ...v.visible, zoom: v.zoom };
    },
    setAgentPresence: (p) => {
      if (p) {
        handle.setAgentCursor({ x: p.x, y: p.y, label: p.action });
        handle.setAgentBusy(true, p.action);
      } else {
        handle.setAgentCursor(null);
        handle.setAgentBusy(false);
      }
    },
  };
}
