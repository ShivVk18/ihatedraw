/**
 * In-memory canvas for unit tests (no DOM). `createMockCanvasHandle` runs the
 * real adapter over a fake `SketchCanvasAPI`, so tests exercise the same
 * transaction and camera logic the board uses.
 */
import {
  createDefaultAppState,
  type AppState,
  type BinaryFiles,
  type CanvasElement,
  type SketchCanvasAPI,
} from "@sketchdoc/core/canvas-types";
import { createCanvasHandle, type CanvasHost } from "./handle-adapter";
import type { AgentCursor, CanvasHandle, Viewport } from "./handle";
import { unionBounds } from "./geometry";

export interface MemoryCanvasApi extends SketchCanvasAPI {
  readonly undoDepth: number;
}

/** A minimal SketchCanvasAPI with the same undo semantics as the native canvas. */
export function createMemoryCanvasApi(init?: { elements?: CanvasElement[]; appState?: Partial<AppState> }): MemoryCanvasApi {
  let elements: CanvasElement[] = (init?.elements ?? []).map((e) => ({ ...e }));
  let appState = createDefaultAppState(init?.appState);
  let files: BinaryFiles = {};
  const undoStack: CanvasElement[][] = [];
  const redoStack: CanvasElement[][] = [];
  return {
    get undoDepth() {
      return undoStack.length;
    },
    getSceneElements: () => elements.filter((e) => !e.isDeleted),
    getSceneElementsIncludingDeleted: () => elements,
    getAppState: () => appState,
    getFiles: () => files,
    addFiles: (list) => {
      files = { ...files, ...Object.fromEntries(list.map((f) => [f.id, f])) };
    },
    updateScene: ({ elements: next, appState: patch, captureUpdate }) => {
      if (next != null) {
        if (captureUpdate === "IMMEDIATELY") {
          undoStack.push(elements);
          redoStack.length = 0;
        }
        elements = [...next];
      }
      if (patch) appState = { ...appState, ...patch };
    },
    setActiveTool: ({ type }) => {
      appState = { ...appState, activeTool: { type } };
    },
    scrollToContent: (target, opts) => {
      const b = unionBounds(target && target.length > 0 ? target : elements);
      if (!b) return;
      const zoom = opts?.fitToContent || opts?.fitToViewport ? Math.min(opts?.maxZoom ?? 1, Math.max(opts?.minZoom ?? 0.2, 1)) : appState.zoom.value;
      appState = { ...appState, zoom: { value: zoom }, scrollX: 400 / zoom - (b.x + b.width / 2), scrollY: 300 / zoom - (b.y + b.height / 2) };
    },
    undo: () => {
      const prev = undoStack.pop();
      if (!prev) return false;
      redoStack.push(elements);
      elements = prev;
      return true;
    },
    redo: () => {
      const next = redoStack.pop();
      if (!next) return false;
      undoStack.push(elements);
      elements = next;
      return true;
    },
  };
}

export interface MockCanvasHandle extends CanvasHandle {
  calls: Array<{ method: string; args: unknown[]; at: number }>;
  /** One undo on the underlying canvas; true when something was undone. */
  undo(): boolean;
  readonly undoDepth: number;
  readonly agentCursor: AgentCursor | null;
  readonly agentBusy: { busy: boolean; status?: string };
}

export function createMockCanvasHandle(init?: {
  elements?: CanvasElement[];
  viewport?: Partial<Pick<Viewport, "width" | "height" | "scrollX" | "scrollY" | "zoom">>;
}): MockCanvasHandle {
  const api = createMemoryCanvasApi({
    elements: init?.elements,
    appState: {
      scrollX: init?.viewport?.scrollX ?? 0,
      scrollY: init?.viewport?.scrollY ?? 0,
      zoom: { value: init?.viewport?.zoom ?? 1 },
    },
  });
  let agentCursor: AgentCursor | null = null;
  let agentBusy: { busy: boolean; status?: string } = { busy: false };
  const host: CanvasHost = {
    getSize: () => ({ width: init?.viewport?.width ?? 800, height: init?.viewport?.height ?? 600 }),
    setAgentCursor: (c) => {
      agentCursor = c;
    },
    setAgentBusy: (busy, status) => {
      agentBusy = { busy, status };
    },
    reducedMotion: () => true,
    wait: () => Promise.resolve(),
    requestFrame: (cb) => {
      const id = setTimeout(cb, 0);
      return () => clearTimeout(id);
    },
  };
  const { handle } = createCanvasHandle(api, host);
  const calls: MockCanvasHandle["calls"] = [];
  const recorded = new Proxy(handle, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        calls.push({ method: String(prop), args, at: calls.length });
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  const mock = Object.create(recorded) as MockCanvasHandle;
  Object.defineProperties(mock, {
    calls: { value: calls },
    undo: { value: () => api.undo() },
    undoDepth: { get: () => api.undoDepth },
    agentCursor: { get: () => agentCursor },
    agentBusy: { get: () => agentBusy },
  });
  return mock;
}
