import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import type { AgentPresence, CanvasViewport, DiagramCanvasPort } from "@sketchdoc/core/canvas-port";

/** Plain-object DiagramCanvasPort (ADR-011) that records every call. */
export function createMockCanvasPort(viewport: CanvasViewport = { x: 0, y: 0, width: 1280, height: 720, zoom: 1 }) {
  const scene = new Map<string, CanvasElement>();
  const log: Array<{ op: string; ids?: string[]; label?: string; fit?: boolean }> = [];
  const commits: Array<{ ids: string[]; label: string }> = [];
  const presence: Array<AgentPresence | null> = [];
  const port: DiagramCanvasPort = {
    getSceneElements: () => [...scene.values()],
    upsertElements: (els) => {
      for (const el of els) scene.set(el.id, el);
      log.push({ op: "upsert", ids: els.map((e) => e.id) });
    },
    commitElements: (els, { label }) => {
      for (const el of els) scene.set(el.id, el);
      commits.push({ ids: els.map((e) => e.id), label });
      log.push({ op: "commit", ids: els.map((e) => e.id), label });
    },
    removeElements: (ids) => {
      for (const id of ids) scene.delete(id);
      log.push({ op: "remove", ids: [...ids] });
    },
    scrollToContent: (target, opts) => {
      log.push({ op: "scroll", ids: (target ?? []).map((e) => e.id), fit: !!(opts?.fitToContent || opts?.fitToViewport) });
    },
    getViewport: () => viewport,
    setAgentPresence: (p) => presence.push(p),
  };
  return { port, scene, log, commits, presence };
}
