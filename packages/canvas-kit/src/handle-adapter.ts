/**
 * `createCanvasHandle` adapts the native canvas API (`SketchCanvasAPI`) to the
 * `CanvasHandle` contract. Pure TypeScript: no React, no DOM access except
 * through the `host`, so it also runs under the in-memory mock.
 *
 * Undo model: `SketchCanvasAPI.updateScene({ captureUpdate: "IMMEDIATELY" })`
 * pushes the scene as it was *before* the update. A transaction records the
 * original of every element it touches and writes with "NEVER"; on commit it
 * puts the "before" scene back silently and re-applies the result with
 * "IMMEDIATELY", which leaves exactly one undo entry for the whole run.
 */
import type { CanvasElement, SketchCanvasAPI } from "@sketchdoc/core/canvas-types";
import { contains, intersects, unionBounds, type Bounds } from "./geometry";
import type {
  AgentCursor,
  CameraOptions,
  CanvasEvent,
  CanvasHandle,
  CanvasTool,
  CanvasTransaction,
  InsertOptions,
  ScrollToContentOptions,
  Viewport,
  WriteOptions,
} from "./handle";

export interface CanvasSafeArea {
  /** Screen px kept clear on each side (tool dock, composer, top controls). */
  offsets: { left: number; right: number; top: number; bottom: number };
  /** A floating panel over the canvas, in canvas screen coordinates. */
  avoidRect?: { x: number; y: number; width: number; height: number } | null;
}

export interface CanvasHost {
  /** Canvas size in screen px. */
  getSize(): { width: number; height: number };
  getSafeArea?(): CanvasSafeArea;
  setAgentCursor?(cursor: AgentCursor | null): void;
  setAgentBusy?(busy: boolean, status?: string): void;
  reducedMotion?(): boolean;
  /** Schedules a frame callback (defaults to requestAnimationFrame or a 16 ms timer). */
  requestFrame?(cb: () => void): () => void;
  /** Resolves after `ms` (defaults to setTimeout). */
  wait?(ms: number): Promise<void>;
}

export interface CanvasHandleController {
  handle: CanvasHandle;
  /** The canvas owner calls this on scene, viewport or selection changes. */
  notify(event: CanvasEvent): void;
}

const NO_OFFSETS = { left: 0, right: 0, top: 0, bottom: 0 };

let txCounter = 0;

function bump(el: CanvasElement): CanvasElement {
  return { ...el, version: (el.version ?? 1) + 1, versionNonce: Math.floor(Math.random() * 1e9), updated: Date.now() };
}

/** A synthetic, invisible element whose bounds equal `b`; lets camera moves reuse scrollToContent. */
function boundsElement(b: Bounds): CanvasElement {
  return {
    id: "__camera_target__",
    type: "rectangle",
    x: b.x,
    y: b.y,
    width: Math.max(1, b.width),
    height: Math.max(1, b.height),
    angle: 0,
    strokeColor: "transparent",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 0,
    strokeStyle: "solid",
    roundness: null,
    roughness: 0,
    opacity: 0,
    seed: 0,
    version: 1,
    versionNonce: 0,
    isDeleted: false,
    groupIds: [],
    frameId: null,
    boundElements: null,
    updated: 0,
    locked: false,
  };
}

export function createCanvasHandle(api: SketchCanvasAPI, host: CanvasHost): CanvasHandleController {
  const listeners: Record<CanvasEvent, Set<() => void>> = {
    change: new Set(),
    viewport: new Set(),
    selection: new Set(),
  };
  let stopFollower: (() => void) | null = null;

  const reducedMotion = () => host.reducedMotion?.() ?? false;
  const wait = (ms: number) =>
    host.wait ? host.wait(ms) : new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));
  const requestFrame =
    host.requestFrame ??
    ((cb: () => void) => {
      if (typeof requestAnimationFrame !== "undefined") {
        const id = requestAnimationFrame(cb);
        return () => cancelAnimationFrame(id);
      }
      const id = setTimeout(cb, 16);
      return () => clearTimeout(id);
    });

  const all = () => api.getSceneElementsIncludingDeleted();
  const live = () => api.getSceneElements();

  /* ----------------------------------------------------------- Transactions */

  interface TxState {
    tx: CanvasTransaction;
    /** id → element before the transaction touched it (null = created inside it). */
    originals: Map<string, CanvasElement | null>;
    state: "open" | "committed" | "rolledBack";
  }
  const open = new Map<string, TxState>();

  const remember = (txs: TxState | undefined, ids: Iterable<string>) => {
    if (!txs) return;
    const current = new Map(all().map((el) => [el.id, el]));
    for (const id of ids) {
      if (!txs.originals.has(id)) txs.originals.set(id, current.get(id) ?? null);
    }
  };

  const stateOf = (opts?: { transaction?: CanvasTransaction }): TxState | undefined => {
    if (!opts?.transaction) return undefined;
    const s = open.get(opts.transaction.id);
    if (!s || s.state !== "open") throw new Error(`Canvas transaction "${opts.transaction.label}" is not open`);
    return s;
  };

  /** The scene with every element the transaction touched put back as it was. */
  const sceneBefore = (s: TxState): CanvasElement[] => {
    const out: CanvasElement[] = [];
    for (const el of all()) {
      if (!s.originals.has(el.id)) out.push(el);
      else {
        const orig = s.originals.get(el.id);
        if (orig) out.push(orig);
      }
    }
    return out;
  };

  const write = (next: CanvasElement[], txs: TxState | undefined, history: boolean) => {
    api.updateScene({ elements: next, captureUpdate: txs || !history ? "NEVER" : "IMMEDIATELY" });
  };

  const beginTransaction = (label: string): CanvasTransaction => {
    const id = `tx_${++txCounter}`;
    const s: TxState = {
      originals: new Map(),
      state: "open",
      tx: undefined as unknown as CanvasTransaction,
    };
    s.tx = {
      id,
      label,
      get state() {
        return s.state;
      },
      commit() {
        if (s.state !== "open") return;
        s.state = "committed";
        open.delete(id);
        if (s.originals.size === 0) return;
        const after = all().slice();
        api.updateScene({ elements: sceneBefore(s), captureUpdate: "NEVER" });
        api.updateScene({ elements: after, captureUpdate: "IMMEDIATELY" });
      },
      rollback() {
        if (s.state !== "open") return;
        s.state = "rolledBack";
        open.delete(id);
        if (s.originals.size === 0) return;
        api.updateScene({ elements: sceneBefore(s), captureUpdate: "NEVER" });
      },
    };
    open.set(id, s);
    return s.tx;
  };

  /* ------------------------------------------------------------------ Write */

  const insertElements = (elements: readonly CanvasElement[], opts?: InsertOptions) => {
    if (elements.length === 0) return;
    const txs = stateOf(opts);
    const agent = opts?.appear === "agent";
    const incoming = elements.map((el) =>
      agent ? { ...el, customData: { ...el.customData, createdBy: "agent" } } : el,
    );
    remember(
      txs,
      incoming.map((el) => el.id),
    );
    const byId = new Map(incoming.map((el) => [el.id, el]));
    const seen = new Set<string>();
    const merged = all().map((el) => {
      const next = byId.get(el.id);
      if (!next) return el;
      seen.add(el.id);
      return next;
    });
    // Frames and groups first so cards paint above them.
    const added = incoming.filter((el) => !seen.has(el.id));
    const back = added.filter((el) => el.type === "frame");
    const front = added.filter((el) => el.type !== "frame");
    write([...back, ...merged, ...front], txs, true);
    if (opts?.select) select(incoming.map((el) => el.id));
  };

  const updateElements = (patches: readonly ({ id: string } & Partial<CanvasElement>)[], opts?: WriteOptions) => {
    if (patches.length === 0) return;
    const txs = stateOf(opts);
    remember(
      txs,
      patches.map((p) => p.id),
    );
    const byId = new Map(patches.map((p) => [p.id, p]));
    const next = all().map((el) => {
      const p = byId.get(el.id);
      return p ? bump({ ...el, ...p, id: el.id }) : el;
    });
    write(next, txs, opts?.history ?? true);
  };

  const removeElements = (ids: readonly string[], opts?: WriteOptions) => {
    if (ids.length === 0) return;
    const txs = stateOf(opts);
    remember(txs, ids);
    const set = new Set(ids);
    // Bound text goes with its container.
    for (const el of all()) if (el.containerId && set.has(el.containerId)) set.add(el.id);
    remember(txs, set);
    const next = all().map((el) => (set.has(el.id) && !el.isDeleted ? bump({ ...el, isDeleted: true }) : el));
    write(next, txs, opts?.history ?? true);
  };

  const select = (ids: readonly string[]) => {
    api.updateScene({ appState: { selectedElementIds: Object.fromEntries(ids.map((id) => [id, true as const])) } });
  };

  /* ------------------------------------------------------------------- Read */

  const getViewport = (): Viewport => {
    const s = api.getAppState();
    const { width, height } = host.getSize();
    const zoom = s.zoom.value || 1;
    return {
      scrollX: s.scrollX,
      scrollY: s.scrollY,
      zoom,
      width,
      height,
      visible: { x: -s.scrollX, y: -s.scrollY, width: width / zoom, height: height / zoom },
    };
  };

  const resolveTargets = (target?: readonly CanvasElement[] | readonly string[]): CanvasElement[] => {
    if (!target || target.length === 0) return live().slice();
    if (typeof target[0] === "string") {
      const ids = new Set(target as readonly string[]);
      return live().filter((el) => ids.has(el.id));
    }
    return (target as readonly CanvasElement[]).slice();
  };

  const findFreeSpace: CanvasHandle["findFreeSpace"] = (size, opts) => {
    const gap = opts?.gap ?? 120;
    const others = live();
    const content = unionBounds(others);
    if (!content) {
      // Empty board: centre the block in the visible area.
      const v = getViewport().visible;
      return { x: Math.round(v.x + (v.width - size.width) / 2), y: Math.round(v.y + (v.height - size.height) / 2) };
    }
    const anchor = (opts?.near && opts.near.length > 0 ? unionBounds(resolveTargets(opts.near)) : null) ?? content;
    const fits = (p: { x: number; y: number }) => {
      const box = { x: p.x - gap / 2, y: p.y - gap / 2, width: size.width + gap, height: size.height + gap };
      return !others.some((el) => {
        const b = unionBounds([el]);
        return b ? intersects(box, b) : false;
      });
    };
    const right = { x: Math.round(anchor.x + anchor.width + gap), y: Math.round(anchor.y) };
    const below = { x: Math.round(anchor.x), y: Math.round(anchor.y + anchor.height + gap) };
    const side = opts?.side ?? "auto";
    const order =
      side === "below" ? [below, right] : side === "right" ? [right, below] : size.width >= size.height ? [below, right] : [right, below];
    for (const p of order) if (fits(p)) return p;
    // Fall back: right of everything, always free.
    return { x: Math.round(content.x + content.width + gap), y: Math.round(content.y) };
  };

  /* ----------------------------------------------------------------- Camera */

  const cameraOpts = (opts: CameraOptions | undefined, fit: boolean, zoom?: number) => {
    const safe = opts?.avoidPanels === false ? undefined : host.getSafeArea?.();
    const pad = opts?.padding ?? 40;
    const o = safe?.offsets ?? NO_OFFSETS;
    const animate = (opts?.animate ?? true) && !reducedMotion();
    const duration = animate ? (opts?.duration ?? 300) : 0;
    return {
      duration,
      options: {
        fitToContent: fit,
        animate,
        duration: Math.max(1, duration),
        minZoom: zoom ?? opts?.minZoom ?? 0.2,
        maxZoom: zoom ?? opts?.maxZoom ?? 1,
        viewportZoomFactor: zoom ? 1 : 0.92,
        canvasOffsets: { left: o.left + pad, right: o.right + pad, top: o.top + pad, bottom: o.bottom + pad },
        avoidRect: safe?.avoidRect ?? null,
      },
    };
  };

  const scrollToContent = async (target?: readonly CanvasElement[] | readonly string[], opts?: ScrollToContentOptions) => {
    const list = resolveTargets(target).filter((el) => !el.isDeleted);
    if (list.length === 0) return;
    const { duration, options } = cameraOpts(opts, opts?.fitToContent ?? true);
    api.scrollToContent(list, options);
    if (duration > 0) await wait(duration);
  };

  const panTo = async (target: Bounds | { x: number; y: number }, opts?: CameraOptions & { zoom?: number }) => {
    const b: Bounds = "width" in target ? target : { x: target.x, y: target.y, width: 1, height: 1 };
    const fit = opts?.zoom !== undefined;
    const { duration, options } = cameraOpts(opts, fit, opts?.zoom);
    api.scrollToContent([boundsElement(b)], options);
    if (duration > 0) await wait(duration);
  };

  const followCamera = (getTarget: () => Bounds | null, opts?: { padding?: number; minZoom?: number }) => {
    stopFollower?.();
    let stopped = false;
    let moving = false;
    let cancelFrame: (() => void) | null = null;
    const tick = () => {
      if (stopped) return;
      const target = getTarget();
      if (target && !moving) {
        const v = getViewport();
        const safe = host.getSafeArea?.()?.offsets ?? NO_OFFSETS;
        const pad = opts?.padding ?? 40;
        const safeRect: Bounds = {
          x: v.visible.x + (safe.left + pad) / v.zoom,
          y: v.visible.y + (safe.top + pad) / v.zoom,
          width: Math.max(1, v.visible.width - (safe.left + safe.right + 2 * pad) / v.zoom),
          height: Math.max(1, v.visible.height - (safe.top + safe.bottom + 2 * pad) / v.zoom),
        };
        if (!contains(safeRect, target)) {
          moving = true;
          const tooBig = target.width > safeRect.width || target.height > safeRect.height;
          void panTo(target, {
            duration: 240,
            zoom: tooBig ? Math.max(opts?.minZoom ?? 0.45, Math.min(v.zoom, (safeRect.width * v.zoom) / target.width)) : undefined,
          }).then(() => {
            moving = false;
          });
        }
      }
      cancelFrame = requestFrame(tick);
    };
    cancelFrame = requestFrame(tick);
    const stop = () => {
      stopped = true;
      cancelFrame?.();
      if (stopFollower === stop) stopFollower = null;
    };
    stopFollower = stop;
    return stop;
  };

  /* --------------------------------------------------------------- Handle */

  const handle: CanvasHandle = {
    getElements: live,
    getElementsById: (ids) => {
      const set = new Set(ids);
      return live().filter((el) => set.has(el.id));
    },
    getSelectedIds: () =>
      Object.entries(api.getAppState().selectedElementIds ?? {})
        .filter(([, on]) => on)
        .map(([id]) => id),
    getViewport,
    getContentBounds: (ids) => unionBounds(ids ? resolveTargets(ids) : live()),
    findFreeSpace,
    beginTransaction,
    insertElements,
    updateElements,
    removeElements,
    select,
    scrollToContent,
    panTo,
    followCamera,
    setActiveTool: (tool: CanvasTool) => api.setActiveTool({ type: tool }),
    getActiveTool: () => ((api.getAppState().activeTool?.type as CanvasTool | undefined) ?? "selection"),
    setAgentCursor: (c) => host.setAgentCursor?.(c),
    setAgentBusy: (busy, status) => host.setAgentBusy?.(busy, status),
    get reducedMotion() {
      return reducedMotion();
    },
    on: (event, cb) => {
      listeners[event].add(cb);
      return () => listeners[event].delete(cb);
    },
  };

  return {
    handle,
    notify: (event) => {
      for (const cb of listeners[event]) cb();
    },
  };
}
