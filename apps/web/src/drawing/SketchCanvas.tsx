"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { expandMoveSet, rerouteBoundArrows } from "@sketchdoc/canvas-kit/bindings";
import {
  createDefaultAppState,
  type AppState,
  type BinaryFileData,
  type BinaryFiles,
  type CanvasElement,
  type CanvasElementType,
  type SketchCanvasAPI,
} from "@sketchdoc/core/canvas-types";
import {
  buildSmoothFreehandPath,
  fontStackForFamily,
  getElementBounds,
} from "./vector-renderer";
import { canvasColors } from "@sketchdoc/ui/tokens";
import { CanvasElements } from "./CanvasElements";
import { canHoldText, contains, isArea, isWrapped, missingHeight, TEXT_INSET, wrapLines } from "./container-text";

export type GridStyle = "crosshair" | "dots" | "lines" | "none";

export interface SketchCanvasProps {
  initialData?: {
    elements?: readonly CanvasElement[];
    appState?: Partial<AppState>;
    files?: BinaryFiles;
  };
  theme: "light" | "dark";
  gridStyle?: GridStyle;
  viewModeEnabled?: boolean;
  onChange?: (
    elements: readonly CanvasElement[],
    appState: AppState,
    files: BinaryFiles,
  ) => void;
  onApiReady?: (api: SketchCanvasAPI) => void;
}

type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

function makeId(prefix = "el"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function bumpEl(el: CanvasElement): CanvasElement {
  return {
    ...el,
    version: (el.version ?? 1) + 1,
    versionNonce: Math.floor(Math.random() * 1e9),
    updated: Date.now(),
  };
}

function createNewElement(
  type: CanvasElementType,
  x: number,
  y: number,
  overrides: Partial<CanvasElement>,
): CanvasElement {
  return {
    id: makeId(type.slice(0, 3)),
    type,
    x,
    y,
    width: 1,
    height: 1,
    angle: 0,
    strokeColor: canvasColors.ink,
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roundness: null,
    roughness: 0,
    opacity: 100,
    seed: Math.floor(Math.random() * 1e6),
    version: 1,
    versionNonce: Math.floor(Math.random() * 1e9),
    isDeleted: false,
    groupIds: [],
    frameId: null,
    boundElements: null,
    updated: Date.now(),
    locked: false,
    ...overrides,
  };
}

const CONNECTABLE_TYPES = new Set<CanvasElementType>([
  "rectangle",
  "squircle",
  "pill",
  "ellipse",
  "diamond",
  "triangle",
  "hexagon",
  "star",
  "sticky",
]);

const CARDINAL_PORTS: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0],
  [1, 0.5],
  [0.5, 1],
  [0, 0.5],
];

function findSnapAnchor(
  elements: readonly CanvasElement[],
  wx: number,
  wy: number,
  excludeId?: string,
): { elementId: string; fixedPoint: readonly [number, number]; x: number; y: number } | null {
  let best: { elementId: string; fixedPoint: readonly [number, number]; x: number; y: number; dist: number } | null = null;
  const maxDist = 28;
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i]!;
    if (el.isDeleted || el.id === excludeId || !CONNECTABLE_TYPES.has(el.type)) continue;
    const inside =
      wx >= el.x - maxDist &&
      wx <= el.x + el.width + maxDist &&
      wy >= el.y - maxDist &&
      wy <= el.y + el.height + maxDist;
    if (!inside) continue;
    for (const fp of CARDINAL_PORTS) {
      const px = el.x + fp[0] * el.width;
      const py = el.y + fp[1] * el.height;
      const dist = Math.hypot(wx - px, wy - py);
      if (dist <= maxDist && (!best || dist < best.dist)) {
        best = { elementId: el.id, fixedPoint: fp, x: px, y: py, dist };
      }
    }
  }
  return best ? { elementId: best.elementId, fixedPoint: best.fixedPoint, x: best.x, y: best.y } : null;
}

function isLinearTool(tool: string): boolean {
  return (
    tool === "line" ||
    tool === "arrow" ||
    tool === "double-arrow" ||
    tool === "connector" ||
    tool === "double-connector" ||
    tool === "curved-connector"
  );
}

function computeElbowPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): Array<[number, number]> {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.abs(dy) >= Math.abs(dx)) {
    const midY = dy / 2;
    return [
      [0, 0],
      [0, midY],
      [dx, midY],
      [dx, dy],
    ];
  }
  const midX = dx / 2;
  return [
    [0, 0],
    [midX, 0],
    [midX, dy],
    [dx, dy],
  ];
}

function hitTestElement(el: CanvasElement, wx: number, wy: number): boolean {
  if (el.isDeleted || el.type === "selection") return false;
  if (el.type === "freedraw" && el.points && el.points.length > 0) {
    const tol = Math.max(8, el.strokeWidth + 4);
    for (const [px, py] of el.points) {
      const dx = el.x + px - wx;
      const dy = el.y + py - wy;
      if (dx * dx + dy * dy <= tol * tol) return true;
    }
    return false;
  }
  if ((el.type === "line" || el.type === "arrow") && el.points && el.points.length >= 2) {
    const tol = Math.max(8, el.strokeWidth + 5);
    for (let i = 0; i < el.points.length - 1; i++) {
      const ax = el.x + el.points[i]![0];
      const ay = el.y + el.points[i]![1];
      const bx = el.x + el.points[i + 1]![0];
      const by = el.y + el.points[i + 1]![1];
      const abx = bx - ax;
      const aby = by - ay;
      const lenSq = abx * abx + aby * aby;
      const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((wx - ax) * abx + (wy - ay) * aby) / lenSq));
      const projX = ax + t * abx;
      const projY = ay + t * aby;
      if ((wx - projX) ** 2 + (wy - projY) ** 2 <= tol * tol) return true;
    }
    return false;
  }
  const b = getElementBounds(el);
  return wx >= b.minX - 4 && wx <= b.maxX + 4 && wy >= b.minY - 4 && wy <= b.maxY + 4;
}

/** Box that fits free text, in scene units. */
function freeTextSize(text: string, fontSize: number, lineHeight = 1.25): { width: number; height: number } {
  const lines = text.split("\n");
  const maxChars = Math.max(4, ...lines.map((l) => l.length));
  return {
    width: Math.max(80, Math.round(maxChars * fontSize * 0.62 + 18)),
    height: Math.max(28, Math.round(lines.length * fontSize * lineHeight + 8)),
  };
}

export function SketchCanvas({
  initialData,
  theme,
  gridStyle = "crosshair",
  viewModeEnabled = false,
  onChange,
  onApiReady,
}: SketchCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const [elements, setElements] = useState<CanvasElement[]>(() =>
    (initialData?.elements ?? []).map((e) => ({ ...e })),
  );
  const [appState, setAppState] = useState<AppState>(() =>
    createDefaultAppState({ ...initialData?.appState, theme }),
  );
  const [files, setFiles] = useState<BinaryFiles>(() => ({ ...(initialData?.files ?? {}) }));
  const elementsRef = useRef<CanvasElement[]>(elements);
  // Elements loaded with the board; only later arrivals animate in.
  const [initialIds] = useState(() => new Set((initialData?.elements ?? []).map((e) => e.id)));
  const appStateRef = useRef<AppState>(appState);
  const filesRef = useRef<BinaryFiles>(files);
  const [activeTool, setActiveToolState] = useState<string>("selection");
  const activeToolRef = useRef<string>("selection");

  const cameraAnimRef = useRef<number | null>(null);
  const undoStackRef = useRef<CanvasElement[][]>([]);
  const redoStackRef = useRef<CanvasElement[][]>([]);
  const spaceDownRef = useRef(false);
  const [spaceDown, setSpaceDown] = useState(false);

  // Marquee selection box in world coords
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  // Active snap port indicator when drawing/hovering connectors
  const [snapAnchor, setSnapAnchor] = useState<{ x: number; y: number } | null>(null);
  // Laser trail points in world coords with timestamps
  const [laserPoints, setLaserPoints] = useState<Array<{ x: number; y: number; ts: number }>>([]);
  // Inline text editor state
  const [editingText, setEditingText] = useState<{
    elementId: string;
    x: number;
    y: number;
    width: number;
    height: number;
    value: string;
    fontSize: number;
    fontFamily: number;
    textAlign: "left" | "center" | "right";
    color: string;
    isBound: boolean;
    /** Text being written for the first time. */
    isNew?: boolean;
    /** Wraps inside its shape; edited in place, lined up the way it is drawn. */
    wrapped?: { top: boolean };
  } | null>(null);
  /** The current press opened the text editor, so it must not take focus back. */
  const openedEditorRef = useRef(false);

  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  const lastLiveEmitRef = useRef(0);
  const emitLiveChange = useCallback(() => {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (now - lastLiveEmitRef.current < 45) return;
    lastLiveEmitRef.current = now;
    onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
  }, []);

  const commitScene = useCallback(
    (
      nextEls: CanvasElement[],
      nextState: Partial<AppState> | null,
      pushHistory = true,
    ) => {
      if (pushHistory) {
        undoStackRef.current.push(elementsRef.current.map((e) => ({ ...e })));
        if (undoStackRef.current.length > 80) undoStackRef.current.shift();
        redoStackRef.current = [];
      }
      elementsRef.current = nextEls;
      if (nextState) {
        appStateRef.current = { ...appStateRef.current, ...nextState };
        setAppState(appStateRef.current);
      }
      setElements(nextEls);
      onChangeRef.current?.(nextEls, appStateRef.current, filesRef.current);
    },
    [],
  );

  const undo = useCallback((): boolean => {
    const prev = undoStackRef.current.pop();
    if (!prev) return false;
    redoStackRef.current.push(elementsRef.current.map((e) => ({ ...e })));
    elementsRef.current = prev;
    setElements(prev);
    onChangeRef.current?.(prev, appStateRef.current, filesRef.current);
    return true;
  }, []);

  const redo = useCallback((): boolean => {
    const next = redoStackRef.current.pop();
    if (!next) return false;
    undoStackRef.current.push(elementsRef.current.map((e) => ({ ...e })));
    elementsRef.current = next;
    setElements(next);
    onChangeRef.current?.(next, appStateRef.current, filesRef.current);
    return true;
  }, []);

  const api = useMemo<SketchCanvasAPI>(
    () => ({
      getSceneElements: () => elementsRef.current.filter((e) => !e.isDeleted),
      getSceneElementsIncludingDeleted: () => elementsRef.current,
      getAppState: () => appStateRef.current,
      getFiles: () => filesRef.current,
      addFiles: (newFiles: BinaryFileData[]) => {
        const next = { ...filesRef.current };
        for (const f of newFiles) next[f.id] = f;
        filesRef.current = next;
        setFiles(next);
      },
      updateScene: ({ elements: nextEls, appState: nextAppState, captureUpdate }) => {
        const shouldPush = captureUpdate === "IMMEDIATELY" && nextEls != null;
        if (shouldPush) {
          undoStackRef.current.push(elementsRef.current.map((e) => ({ ...e })));
          if (undoStackRef.current.length > 80) undoStackRef.current.shift();
          redoStackRef.current = [];
        }
        if (nextEls != null) {
          elementsRef.current = [...nextEls];
          setElements(elementsRef.current);
        }
        if (nextAppState != null) {
          appStateRef.current = { ...appStateRef.current, ...nextAppState };
          setAppState(appStateRef.current);
        }
        onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
      },
      setActiveTool: ({ type }) => {
        activeToolRef.current = type;
        setActiveToolState(type);
        const shouldClearSel = type !== "selection" && Object.values(appStateRef.current.selectedElementIds).some(Boolean);
        appStateRef.current = {
          ...appStateRef.current,
          activeTool: { type },
          ...(shouldClearSel ? { selectedElementIds: {} } : {}),
        };
        setAppState(appStateRef.current);
        if (shouldClearSel) {
          onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
        }
      },
      scrollToContent: (target, opts) => {
        const container = containerRef.current;
        if (!container) return;
        const list = (target && target.length > 0 ? target : elementsRef.current).filter(
          (e) => !e.isDeleted,
        );
        if (list.length === 0) return;

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const el of list) {
          const b = getElementBounds(el);
          minX = Math.min(minX, b.minX);
          minY = Math.min(minY, b.minY);
          maxX = Math.max(maxX, b.maxX);
          maxY = Math.max(maxY, b.maxY);
        }
        const cw = container.clientWidth || 800;
        const ch = container.clientHeight || 600;
        const base = {
          left: opts?.canvasOffsets?.left ?? 40,
          right: opts?.canvasOffsets?.right ?? 40,
          top: opts?.canvasOffsets?.top ?? 40,
          bottom: opts?.canvasOffsets?.bottom ?? 40,
        };
        const contentW = Math.max(1, maxX - minX);
        const contentH = Math.max(1, maxY - minY);
        const fitting = Boolean(opts?.fitToContent || opts?.fitToViewport);
        const zoomFor = (o: typeof base) => {
          const w = Math.max(120, cw - o.left - o.right);
          const h = Math.max(120, ch - o.top - o.bottom);
          const raw = Math.min(w / contentW, h / contentH) * (opts?.viewportZoomFactor ?? 0.85);
          return Math.max(opts?.minZoom ?? 0.2, Math.min(opts?.maxZoom ?? 2, Number(raw.toFixed(2))));
        };
        // Free areas around a floating panel: beside it or below it.
        const candidates = [base];
        const avoid = opts?.avoidRect;
        if (avoid) {
          candidates.length = 0;
          candidates.push(
            { ...base, left: Math.max(base.left, avoid.x + avoid.width + 16) },
            { ...base, top: Math.max(base.top, avoid.y + avoid.height + 16) },
          );
        }
        const offsets = fitting
          ? candidates.reduce((a, b) => (zoomFor(b) > zoomFor(a) ? b : a))
          : candidates[0]!;
        const leftOff = offsets.left;
        const topOff = offsets.top;
        const availW = Math.max(120, cw - offsets.left - offsets.right);
        const availH = Math.max(120, ch - offsets.top - offsets.bottom);
        const zoomVal = fitting ? zoomFor(offsets) : appStateRef.current.zoom.value;

        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        const centerScreenX = leftOff + availW / 2;
        const centerScreenY = topOff + availH / 2;
        const nextScrollX = centerScreenX / zoomVal - cx;
        const nextScrollY = centerScreenY / zoomVal - cy;

        const apply = (sx: number, sy: number, z: number) => {
          appStateRef.current = { ...appStateRef.current, scrollX: sx, scrollY: sy, zoom: { value: z } };
          setAppState(appStateRef.current);
          onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
        };
        if (cameraAnimRef.current !== null) cancelAnimationFrame(cameraAnimRef.current);
        cameraAnimRef.current = null;
        const reduceMotion =
          typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        if (!opts?.animate || reduceMotion || typeof requestAnimationFrame === "undefined") {
          apply(nextScrollX, nextScrollY, zoomVal);
          return;
        }
        // Tween in screen space: interpolate zoom and the world point at the
        // target screen centre so the motion reads as one smooth glide.
        const from = appStateRef.current;
        const z0 = from.zoom.value;
        const startCx = centerScreenX / z0 - from.scrollX;
        const startCy = centerScreenY / z0 - from.scrollY;
        const duration = Math.max(1, opts.duration ?? 300);
        const t0 = performance.now();
        const step = (now: number) => {
          const t = Math.min(1, (now - t0) / duration);
          const k = 1 - Math.pow(1 - t, 3);
          const z = z0 + (zoomVal - z0) * k;
          const wx = startCx + (cx - startCx) * k;
          const wy = startCy + (cy - startCy) * k;
          apply(centerScreenX / z - wx, centerScreenY / z - wy, z);
          cameraAnimRef.current = t < 1 ? requestAnimationFrame(step) : null;
        };
        cameraAnimRef.current = requestAnimationFrame(step);
      },
      undo,
      redo,
    }),
    [redo, undo],
  );

  // Call through a ref: callers pass an inline callback, and depending on it would
  // re-fire on every render (the editor sets state in it, which loops).
  const onApiReadyRef = useRef(onApiReady);
  useEffect(() => {
    onApiReadyRef.current = onApiReady;
  });
  useEffect(() => {
    onApiReadyRef.current?.(api);
  }, [api]);

  useEffect(() => {
    appStateRef.current = { ...appStateRef.current, theme };
    setAppState(appStateRef.current);
  }, [theme]);

  // Fade laser trail points automatically
  useEffect(() => {
    if (laserPoints.length === 0) return;
    const t = setInterval(() => {
      const cutoff = Date.now() - 850;
      setLaserPoints((prev) => prev.filter((p) => p.ts >= cutoff));
    }, 50);
    return () => clearInterval(t);
  }, [laserPoints.length]);

  const screenToWorld = useCallback((clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const sx = clientX - (rect?.left ?? 0);
    const sy = clientY - (rect?.top ?? 0);
    const z = appStateRef.current.zoom.value || 1;
    return {
      x: sx / z - appStateRef.current.scrollX,
      y: sy / z - appStateRef.current.scrollY,
    };
  }, []);

  // Interaction state ref for smooth 60fps pointer drags
  const dragRef = useRef<
    | null
    | { kind: "pan"; startClientX: number; startClientY: number; origScrollX: number; origScrollY: number }
    | { kind: "marquee"; startX: number; startY: number }
    | { kind: "move"; startX: number; startY: number; origElements: Map<string, CanvasElement>; moved: boolean }
    | {
        kind: "resize";
        handle: ResizeHandle;
        startX: number;
        startY: number;
        origBox: { x: number; y: number; w: number; h: number };
        origElements: Map<string, CanvasElement>;
      }
    | { kind: "draw_shape"; elementId: string; startX: number; startY: number; shape: CanvasElementType }
    | {
        kind: "draw_linear";
        elementId: string;
        startX: number;
        startY: number;
        elbowed: boolean;
        startElementId?: string;
        endElementId?: string;
      }
    | { kind: "draw_freedraw"; elementId: string; originX: number; originY: number }
    | { kind: "erase" }
    | { kind: "laser" }
  >(null);

  const visibleElements = useMemo(
    () => elements.filter((e) => !e.isDeleted && e.type !== "selection"),
    [elements],
  );

  const selectedIds = appState.selectedElementIds;
  const selectedList = useMemo(
    () => visibleElements.filter((e) => selectedIds[e.id]),
    [selectedIds, visibleElements],
  );

  const selectionBox = useMemo(() => {
    if (selectedList.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of selectedList) {
      const b = getElementBounds(el);
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    return { x: minX, y: minY, width: Math.max(4, maxX - minX), height: Math.max(4, maxY - minY) };
  }, [selectedList]);

  const commitInlineText = useCallback(() => {
    if (!editingText) return;
    const trimmed = editingText.value;
    const discard = !trimmed.trim() && (!editingText.isBound || Boolean(editingText.isNew));
    let nextEls = elementsRef.current.map((el) => {
      if (discard && el.boundElements?.some((b) => b.id === editingText.elementId)) {
        return bumpEl({ ...el, boundElements: el.boundElements.filter((b) => b.id !== editingText.elementId) });
      }
      if (el.id !== editingText.elementId) return el;
      if (discard) return bumpEl({ ...el, isDeleted: true });
      if (!editingText.isBound) {
        const fs = el.fontSize ?? editingText.fontSize ?? 18;
        return bumpEl({ ...el, text: trimmed, originalText: trimmed, ...freeTextSize(trimmed, fs, el.lineHeight) });
      }
      return bumpEl({
        ...el,
        text: trimmed,
        originalText: trimmed,
        ...(editingText.wrapped ? { customData: { ...el.customData, wrap: true } } : {}),
      });
    });
    // The shape grows until its text fits.
    const written = nextEls.find((el) => el.id === editingText.elementId);
    const extra = written && !written.isDeleted && isWrapped(written) ? missingHeight(written) : 0;
    if (written?.containerId && extra > 0) {
      const shapeId = written.containerId;
      nextEls = nextEls.map((el) => (el.id === shapeId || el.id === written.id ? bumpEl({ ...el, height: el.height + extra }) : el));
      nextEls = rerouteBoundArrows(nextEls, new Set([shapeId]));
    }
    setEditingText(null);
    // Adding the text was already an undo step; one undo removes it whole.
    commitScene(nextEls, null, !editingText.isNew);
  }, [commitScene, editingText]);

  /** Starts typing on the board itself, at a point: text with no shape around it. */
  const startFreeText = (pt: { x: number; y: number }, frameId: string | null = null) => {
    const s = appStateRef.current;
    const newEl = createNewElement("text", pt.x, pt.y - 12, {
      width: 160,
      height: 32,
      strokeColor: s.currentItemStrokeColor,
      strokeWidth: 1,
      opacity: s.currentItemOpacity,
      text: "",
      originalText: "",
      fontSize: s.currentItemFontSize || 18,
      fontFamily: s.currentItemFontFamily || 2,
      textAlign: "left",
      verticalAlign: "top",
      containerId: null,
      frameId,
      lineHeight: 1.25,
      autoResize: true,
    });
    commitScene([...elementsRef.current, newEl], { selectedElementIds: { [newEl.id]: true } }, true);
    setEditingText({
      elementId: newEl.id,
      x: newEl.x,
      y: newEl.y,
      width: newEl.width,
      height: newEl.height,
      value: "",
      fontSize: newEl.fontSize ?? 18,
      fontFamily: newEl.fontFamily ?? 2,
      textAlign: "left",
      color: newEl.strokeColor,
      isBound: false,
      isNew: true,
    });
  };

  /**
   * Writes into whatever is under the point. Shapes take the text as their
   * label; frames and boxes around other shapes take it where it was clicked;
   * on the bare board it stands alone.
   */
  const writeAt = (pt: { x: number; y: number }, hit: CanvasElement | undefined) => {
    if (hit?.type === "text") openTextEditorFor(hit);
    else if (!hit || !canHoldText(hit)) startFreeText(pt);
    else if (isArea(hit, elementsRef.current)) startFreeText(pt, hit.id);
    else openTextEditorFor(hit);
  };

  const openTextEditorFor = useCallback((el: CanvasElement) => {
    // If shape has a bound text element, edit that bound text; otherwise create one
    const boundTexts = elementsRef.current.filter(
      (other) => !other.isDeleted && other.type === "text" && other.containerId === el.id,
    );
    // Diagram cards hold several texts (type tag, label, note): edit the label.
    const bound = boundTexts.find((t) => t.customData?.role === "label") ?? boundTexts[0];
    if (el.type === "text") {
      setEditingText({
        elementId: el.id,
        x: el.x,
        y: el.y,
        width: Math.max(120, el.width),
        height: Math.max(36, el.height),
        value: el.text ?? "",
        fontSize: el.fontSize ?? 16,
        fontFamily: el.fontFamily ?? 2,
        textAlign: el.textAlign ?? "left",
        color: el.strokeColor,
        isBound: Boolean(el.containerId),
      });
      return;
    }
    // Text that fills its shape wraps in it; diagram cards lay out their own lines.
    const fills = bound && !bound.customData?.role && canHoldText(el) && Math.abs(bound.width - (el.width - TEXT_INSET * 2)) < 1;
    if (bound && (isWrapped(bound) || fills)) {
      setEditingText({
        elementId: bound.id,
        x: bound.x,
        y: bound.y,
        width: bound.width,
        height: bound.height,
        value: bound.text ?? "",
        fontSize: bound.fontSize ?? 16,
        fontFamily: bound.fontFamily ?? 2,
        textAlign: bound.textAlign ?? "center",
        color: bound.strokeColor,
        isBound: true,
        wrapped: { top: bound.verticalAlign === "top" },
      });
      return;
    }
    if (bound) {
      setEditingText({
        elementId: bound.id,
        x: el.x + 12,
        y: el.y + 12,
        width: Math.max(80, el.width - 24),
        height: Math.max(32, el.height - 24),
        value: bound.text ?? "",
        fontSize: bound.fontSize ?? 16,
        fontFamily: bound.fontFamily ?? 2,
        textAlign: bound.textAlign ?? (el.type === "sticky" ? "left" : "center"),
        color: bound.strokeColor,
        isBound: true,
      });
      return;
    }
    // Create a new bound text element inside this shape
    const isSticky = el.type === "sticky";
    const txtId = makeId("txt");
    const newTxt = createNewElement("text", el.x + TEXT_INSET, el.y + TEXT_INSET, {
      id: txtId,
      width: Math.max(60, el.width - TEXT_INSET * 2),
      height: Math.max(28, el.height - TEXT_INSET * 2),
      // Labels on stickies and light-bordered cards use ink so text stays readable.
      strokeColor: isSticky || (canvasColors.quietStrokes as readonly string[]).includes((el.strokeColor ?? "").toLowerCase()) ? canvasColors.ink : el.strokeColor || canvasColors.ink,
      strokeWidth: 1,
      opacity: el.opacity ?? 100,
      groupIds: [...el.groupIds],
      frameId: el.frameId,
      text: "",
      originalText: "",
      fontSize: 16,
      fontFamily: appStateRef.current.currentItemFontFamily || 2,
      textAlign: isSticky ? "left" : "center",
      verticalAlign: isSticky ? "top" : "middle",
      containerId: el.id,
      lineHeight: 1.3,
      autoResize: false,
      customData: { wrap: true },
    });
    const updatedParent = bumpEl({
      ...el,
      boundElements: [...(el.boundElements ?? []), { id: txtId, type: "text" }],
    });
    const nextEls = [
      ...elementsRef.current.map((item) => (item.id === el.id ? updatedParent : item)),
      newTxt,
    ];
    commitScene(nextEls, { selectedElementIds: { [el.id]: true } }, true);
    setEditingText({
      elementId: txtId,
      x: newTxt.x,
      y: newTxt.y,
      width: newTxt.width,
      height: newTxt.height,
      value: "",
      fontSize: 16,
      fontFamily: newTxt.fontFamily ?? 2,
      textAlign: newTxt.textAlign ?? "center",
      color: newTxt.strokeColor,
      isBound: true,
      isNew: true,
      wrapped: { top: isSticky },
    });
  }, [commitScene]);

  const clipboardRef = useRef<CanvasElement[]>([]);

  // Keyboard shortcuts inside canvas
  useEffect(() => {
    const TOOL_SHORTCUTS: Record<string, string> = {
      v: "selection",
      h: "hand",
      p: "freedraw",
      m: "marker",
      e: "eraser",
      r: "rectangle",
      u: "squircle",
      b: "pill",
      o: "ellipse",
      d: "diamond",
      "3": "triangle",
      "6": "hexagon",
      "5": "star",
      s: "sticky",
      f: "frame",
      l: "line",
      a: "arrow",
      w: "double-arrow",
      t: "text",
      c: "connector",
      x: "double-connector",
      q: "curved-connector",
      k: "laser",
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (editingText) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      if (e.code === "Space") {
        spaceDownRef.current = true;
        setSpaceDown(true);
      }

      if ((e.metaKey || e.ctrlKey) && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        const nextZoom = Math.min(4, Number((appStateRef.current.zoom.value + 0.15).toFixed(2)));
        appStateRef.current = { ...appStateRef.current, zoom: { value: nextZoom } };
        setAppState(appStateRef.current);
        onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "-") {
        e.preventDefault();
        const nextZoom = Math.max(0.1, Number((appStateRef.current.zoom.value - 0.15).toFixed(2)));
        appStateRef.current = { ...appStateRef.current, zoom: { value: nextZoom } };
        setAppState(appStateRef.current);
        onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "0") {
        e.preventDefault();
        appStateRef.current = { ...appStateRef.current, zoom: { value: 1 } };
        setAppState(appStateRef.current);
        onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
        return;
      }

      if (viewModeEnabled) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        const allSel = Object.fromEntries(
          elementsRef.current.filter((el) => !el.isDeleted).map((el) => [el.id, true]),
        );
        commitScene(elementsRef.current, { selectedElementIds: allSel }, false);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "c") {
        const sel = appStateRef.current.selectedElementIds;
        const copied = elementsRef.current.filter((el) => !el.isDeleted && sel[el.id]);
        if (copied.length > 0) {
          clipboardRef.current = copied.map((el) => ({ ...el }));
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "v") {
        if (clipboardRef.current.length === 0) return;
        e.preventDefault();
        const clones = clipboardRef.current.map((el) =>
          createNewElement(el.type, el.x + 24, el.y + 24, {
            ...el,
            id: makeId(el.type.slice(0, 3)),
            locked: false,
          }),
        );
        clipboardRef.current = clones.map((el) => ({ ...el }));
        const nextSel = Object.fromEntries(clones.map((c) => [c.id, true]));
        commitScene([...elementsRef.current, ...clones], { selectedElementIds: nextSel }, true);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        const sel = appStateRef.current.selectedElementIds;
        const selected = elementsRef.current.filter((el) => !el.isDeleted && sel[el.id]);
        if (selected.length === 0) return;
        const clones = selected.map((el) =>
          createNewElement(el.type, el.x + 20, el.y + 20, {
            ...el,
            id: makeId(el.type.slice(0, 3)),
            locked: false,
          }),
        );
        const nextSel = Object.fromEntries(clones.map((c) => [c.id, true]));
        commitScene([...elementsRef.current, ...clones], { selectedElementIds: nextSel }, true);
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        const sel = appStateRef.current.selectedElementIds;
        if (!Object.values(sel).some(Boolean)) return;
        e.preventDefault();
        const delSet = new Set(Object.keys(sel).filter((k) => sel[k]));
        for (const el of elementsRef.current) {
          if (el.type === "text" && el.containerId && delSet.has(el.containerId)) {
            delSet.add(el.id);
          }
        }
        const nextEls = elementsRef.current.map((el) =>
          delSet.has(el.id) ? bumpEl({ ...el, isDeleted: true }) : el,
        );
        commitScene(nextEls, { selectedElementIds: {} }, true);
        return;
      }
      if (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const sel = appStateRef.current.selectedElementIds;
        if (!Object.values(sel).some(Boolean)) return;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        const nextEls = elementsRef.current.map((el) => {
          const isChild = el.type === "text" && el.containerId && sel[el.containerId];
          if ((!sel[el.id] && !isChild) || el.isDeleted || el.locked) return el;
          return bumpEl({ ...el, x: el.x + dx, y: el.y + dy });
        });
        commitScene(nextEls, null, true);
        return;
      }
      if (e.key === "Escape") {
        commitScene(elementsRef.current, { selectedElementIds: {}, activeTool: { type: "selection" } }, false);
        activeToolRef.current = "selection";
        setActiveToolState("selection");
        return;
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const mapped = TOOL_SHORTCUTS[e.key.toLowerCase()];
        if (mapped) {
          activeToolRef.current = mapped;
          setActiveToolState(mapped);
          const shouldClearSel = mapped !== "selection" && Object.values(appStateRef.current.selectedElementIds).some(Boolean);
          appStateRef.current = {
            ...appStateRef.current,
            activeTool: { type: mapped },
            ...(shouldClearSel ? { selectedElementIds: {} } : {}),
          };
          setAppState(appStateRef.current);
          onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        spaceDownRef.current = false;
        setSpaceDown(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [commitScene, editingText, redo, undo, viewModeEnabled]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // The user takes the camera: stop any running camera animation.
    if (cameraAnimRef.current !== null) {
      cancelAnimationFrame(cameraAnimRef.current);
      cameraAnimRef.current = null;
    }
    if (editingText) {
      commitInlineText();
    }
    e.currentTarget.setPointerCapture(e.pointerId);

    const tool = spaceDownRef.current || e.button === 1 ? "hand" : activeToolRef.current;
    if (viewModeEnabled || tool === "hand") {
      dragRef.current = {
        kind: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        origScrollX: appStateRef.current.scrollX,
        origScrollY: appStateRef.current.scrollY,
      };
      return;
    }

    const pt = screenToWorld(e.clientX, e.clientY);

    if (tool === "laser") {
      dragRef.current = { kind: "laser" };
      setLaserPoints((prev) => [...prev, { x: pt.x, y: pt.y, ts: Date.now() }]);
      return;
    }

    if (tool === "eraser") {
      dragRef.current = { kind: "erase" };
      const hit = [...visibleElements].reverse().find((el) => hitTestElement(el, pt.x, pt.y));
      if (hit) {
        const nextEls = elementsRef.current.map((el) =>
          el.id === hit.id || (el.type === "text" && el.containerId === hit.id)
            ? bumpEl({ ...el, isDeleted: true })
            : el,
        );
        commitScene(nextEls, null, true);
      }
      return;
    }

    if (tool === "selection") {
      // Top-most hit test (skip bound text child so clicking hits parent shape)
      const hit = [...visibleElements]
        .reverse()
        .find((el) => !(el.type === "text" && el.containerId) && hitTestElement(el, pt.x, pt.y));

      if (hit) {
        const prevSel = appStateRef.current.selectedElementIds;
        let nextSel: Record<string, boolean>;
        if (e.shiftKey) {
          nextSel = { ...prevSel, [hit.id]: !prevSel[hit.id] };
        } else if (prevSel[hit.id]) {
          nextSel = prevSel;
        } else {
          nextSel = { [hit.id]: true };
        }
        appStateRef.current = { ...appStateRef.current, selectedElementIds: nextSel };
        setAppState(appStateRef.current);
        onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);

        // Prepare move for all selected elements + bound text, frame children
        // and arrows connected at both ends.
        const moveIds = expandMoveSet(
          elementsRef.current,
          Object.keys(nextSel).filter((k) => nextSel[k]),
        );
        const origMap = new Map<string, CanvasElement>();
        for (const el of elementsRef.current) {
          if (moveIds.has(el.id) && !el.locked) origMap.set(el.id, { ...el });
        }
        dragRef.current = { kind: "move", startX: pt.x, startY: pt.y, origElements: origMap, moved: false };
      } else {
        appStateRef.current = { ...appStateRef.current, selectedElementIds: {} };
        setAppState(appStateRef.current);
        onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
        dragRef.current = { kind: "marquee", startX: pt.x, startY: pt.y };
        setMarquee({ x: pt.x, y: pt.y, w: 0, h: 0 });
      }
      return;
    }

    if (tool === "text") {
      appStateRef.current = { ...appStateRef.current, activeTool: { type: "selection" } };
      writeAt(
        pt,
        [...visibleElements]
          .reverse()
          .find((el) => (canHoldText(el) || (el.type === "text" && !el.containerId)) && hitTestElement(el, pt.x, pt.y)),
      );
      activeToolRef.current = "selection";
      setActiveToolState("selection");
      openedEditorRef.current = true;
      return;
    }

    if (tool === "freedraw" || tool === "marker") {
      const s = appStateRef.current;
      const newEl = createNewElement("freedraw", pt.x, pt.y, {
        strokeColor: s.currentItemStrokeColor,
        strokeWidth: s.currentItemStrokeWidth,
        opacity: s.currentItemOpacity,
        points: [[0, 0]],
        pressures: [0.5],
        simulatePressure: true,
      });
      const id = newEl.id;
      const nextEls = [...elementsRef.current, newEl];
      undoStackRef.current.push(elementsRef.current.map((item) => ({ ...item })));
      elementsRef.current = nextEls;
      setElements(nextEls);
      dragRef.current = { kind: "draw_freedraw", elementId: id, originX: pt.x, originY: pt.y };
      return;
    }

    if (
      tool === "line" ||
      tool === "arrow" ||
      tool === "double-arrow" ||
      tool === "connector" ||
      tool === "double-connector" ||
      tool === "curved-connector"
    ) {
      const s = appStateRef.current;
      const isArrow = tool !== "line";
      const isDouble = tool === "double-arrow" || tool === "double-connector";
      const elbowed =
        tool === "connector" ||
        tool === "double-connector" ||
        (tool === "arrow" && s.currentItemArrowType === "elbow");
      const isCurved = tool === "curved-connector";
      const startSnap = findSnapAnchor(visibleElements, pt.x, pt.y);
      const sx = startSnap ? startSnap.x : pt.x;
      const sy = startSnap ? startSnap.y : pt.y;
      const newEl = createNewElement(isArrow ? "arrow" : "line", sx, sy, {
        strokeColor: s.currentItemStrokeColor,
        strokeWidth: s.currentItemStrokeWidth,
        strokeStyle: s.currentItemStrokeStyle,
        roundness: isCurved ? { type: 2 } : null,
        opacity: s.currentItemOpacity,
        points: [[0, 0], [1, 1]],
        startBinding: startSnap ? { elementId: startSnap.elementId, fixedPoint: startSnap.fixedPoint } : null,
        endBinding: null,
        startArrowhead: isDouble ? "arrow" : isArrow ? s.currentItemStartArrowhead : null,
        endArrowhead: isArrow ? s.currentItemEndArrowhead ?? "arrow" : null,
        elbowed,
      });
      const id = newEl.id;
      const nextEls = [...elementsRef.current, newEl];
      undoStackRef.current.push(elementsRef.current.map((item) => ({ ...item })));
      elementsRef.current = nextEls;
      setElements(nextEls);
      setSnapAnchor(startSnap ? { x: startSnap.x, y: startSnap.y } : null);
      dragRef.current = {
        kind: "draw_linear",
        elementId: id,
        startX: sx,
        startY: sy,
        elbowed,
        startElementId: startSnap?.elementId,
      };
      return;
    }

    // Shape creation (rectangle, squircle, pill, ellipse, diamond, triangle, hexagon, star, sticky, frame)
    const shapeType = tool as CanvasElementType;
    const s = appStateRef.current;
    const isSticky = shapeType === "sticky";
    const isFrame = shapeType === "frame";
    const isGlassShape = shapeType === "squircle" || shapeType === "pill";
    // "Card" tool: a plain rectangle drawn with the default ink stroke becomes a
    // white, softly bordered, rounded card.
    const isCard =
      shapeType === "rectangle" &&
      ["", "transparent", canvasColors.white.toLowerCase()].includes((s.currentItemBackgroundColor ?? "").toLowerCase()) &&
      (canvasColors.defaultInks as readonly string[]).includes((s.currentItemStrokeColor ?? "").toLowerCase());
    const newEl = createNewElement(shapeType, pt.x, pt.y, {
      strokeColor: isSticky ? canvasColors.stickyStroke : isFrame ? canvasColors.frameStroke : isGlassShape ? canvasColors.glassStroke : isCard ? canvasColors.cardStroke : s.currentItemStrokeColor,
      backgroundColor: isSticky ? canvasColors.stickyFill : isFrame ? "transparent" : isGlassShape ? canvasColors.glassFill : isCard ? canvasColors.white : s.currentItemBackgroundColor,
      fillStyle: isGlassShape ? "glass" : s.currentItemFillStyle,
      strokeWidth: isFrame ? 1.25 : isGlassShape || isCard ? 1.5 : s.currentItemStrokeWidth,
      strokeStyle: isFrame ? "dashed" : s.currentItemStrokeStyle,
      roundness: shapeType === "rectangle" ? { type: 3 } : null,
      opacity: s.currentItemOpacity,
      name: isFrame ? "Frame" : undefined,
    });
    const id = newEl.id;
    const nextEls = [...elementsRef.current, newEl];
    undoStackRef.current.push(elementsRef.current.map((item) => ({ ...item })));
    elementsRef.current = nextEls;
    setElements(nextEls);
    dragRef.current = { kind: "draw_shape", elementId: id, startX: pt.x, startY: pt.y, shape: shapeType };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) {
      if (!viewModeEnabled && isLinearTool(activeToolRef.current)) {
        const pt = screenToWorld(e.clientX, e.clientY);
        const snap = findSnapAnchor(visibleElements, pt.x, pt.y);
        setSnapAnchor(snap ? { x: snap.x, y: snap.y } : null);
      } else if (snapAnchor) {
        setSnapAnchor(null);
      }
      return;
    }

    if (drag.kind === "pan") {
      const z = appStateRef.current.zoom.value || 1;
      const dx = (e.clientX - drag.startClientX) / z;
      const dy = (e.clientY - drag.startClientY) / z;
      appStateRef.current = {
        ...appStateRef.current,
        scrollX: drag.origScrollX + dx,
        scrollY: drag.origScrollY + dy,
      };
      setAppState(appStateRef.current);
      return;
    }

    const pt = screenToWorld(e.clientX, e.clientY);

    if (drag.kind === "laser") {
      setLaserPoints((prev) => [...prev.slice(-40), { x: pt.x, y: pt.y, ts: Date.now() }]);
      return;
    }

    if (drag.kind === "erase") {
      const hit = [...visibleElements].reverse().find((el) => hitTestElement(el, pt.x, pt.y));
      if (hit) {
        const nextEls = elementsRef.current.map((el) =>
          el.id === hit.id || (el.type === "text" && el.containerId === hit.id)
            ? bumpEl({ ...el, isDeleted: true })
            : el,
        );
        elementsRef.current = nextEls;
        setElements(nextEls);
        emitLiveChange();
      }
      return;
    }

    if (drag.kind === "marquee") {
      const x = Math.min(drag.startX, pt.x);
      const y = Math.min(drag.startY, pt.y);
      const w = Math.abs(pt.x - drag.startX);
      const h = Math.abs(pt.y - drag.startY);
      setMarquee({ x, y, w, h });
      const nextSel: Record<string, boolean> = {};
      for (const el of visibleElements) {
        if (el.type === "text" && el.containerId) continue;
        const b = getElementBounds(el);
        if (b.minX <= x + w && b.maxX >= x && b.minY <= y + h && b.maxY >= y) {
          nextSel[el.id] = true;
        }
      }
      appStateRef.current = { ...appStateRef.current, selectedElementIds: nextSel };
      setAppState(appStateRef.current);
      return;
    }

    if (drag.kind === "move") {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) drag.moved = true;
      const translated = elementsRef.current.map((el) => {
        const orig = drag.origElements.get(el.id);
        if (!orig) return el;
        return bumpEl({ ...orig, x: orig.x + dx, y: orig.y + dy });
      });
      // Arrows bound to one moving element re-route to follow it.
      const nextEls = rerouteBoundArrows(translated, new Set(drag.origElements.keys()));
      elementsRef.current = nextEls;
      setElements(nextEls);
      emitLiveChange();
      return;
    }

    if (drag.kind === "resize") {
      const { handle, origBox, origElements } = drag;
      let nx = origBox.x;
      let ny = origBox.y;
      let nw = origBox.w;
      let nh = origBox.h;
      if (handle.includes("e")) nw = Math.max(12, pt.x - origBox.x);
      if (handle.includes("s")) nh = Math.max(12, pt.y - origBox.y);
      if (handle.includes("w")) {
        const right = origBox.x + origBox.w;
        nx = Math.min(right - 12, pt.x);
        nw = right - nx;
      }
      if (handle.includes("n")) {
        const bottom = origBox.y + origBox.h;
        ny = Math.min(bottom - 12, pt.y);
        nh = bottom - ny;
      }
      const sx = nw / Math.max(1, origBox.w);
      const sy = nh / Math.max(1, origBox.h);

      const resized = elementsRef.current.map((el) => {
        const orig = origElements.get(el.id);
        if (!orig) return el;
        const relX = orig.x - origBox.x;
        const relY = orig.y - origBox.y;
        const nextW = Math.max(8, orig.width * sx);
        const nextH = Math.max(8, orig.height * sy);
        const nextPts = orig.points?.map(([px, py]) => [px * sx, py * sy] as const);
        return bumpEl({
          ...orig,
          x: nx + relX * sx,
          y: ny + relY * sy,
          width: nextW,
          height: nextH,
          ...(nextPts ? { points: nextPts } : {}),
        });
      });
      const nextEls = rerouteBoundArrows(resized, new Set(origElements.keys()));
      elementsRef.current = nextEls;
      setElements(nextEls);
      emitLiveChange();
      return;
    }

    if (drag.kind === "draw_freedraw") {
      const dx = pt.x - drag.originX;
      const dy = pt.y - drag.originY;
      const nextEls = elementsRef.current.map((el) => {
        if (el.id !== drag.elementId) return el;
        const pts = [...(el.points ?? []), [dx, dy] as const];
        let minX = 0;
        let minY = 0;
        let maxX = 0;
        let maxY = 0;
        for (const [px, py] of pts) {
          minX = Math.min(minX, px);
          minY = Math.min(minY, py);
          maxX = Math.max(maxX, px);
          maxY = Math.max(maxY, py);
        }
        return bumpEl({
          ...el,
          points: pts,
          width: Math.max(1, maxX - minX),
          height: Math.max(1, maxY - minY),
        });
      });
      elementsRef.current = nextEls;
      setElements(nextEls);
      emitLiveChange();
      return;
    }

    if (drag.kind === "draw_linear") {
      const endSnap = findSnapAnchor(visibleElements, pt.x, pt.y, drag.startElementId);
      setSnapAnchor(endSnap ? { x: endSnap.x, y: endSnap.y } : null);
      const ex = endSnap ? endSnap.x : pt.x;
      const ey = endSnap ? endSnap.y : pt.y;
      const dx = ex - drag.startX;
      const dy = ey - drag.startY;
      drag.endElementId = endSnap?.elementId;
      const pts: Array<[number, number]> = drag.elbowed
        ? computeElbowPoints(0, 0, dx, dy)
        : [
            [0, 0],
            [dx, dy],
          ];
      const nextEls = elementsRef.current.map((el) =>
        el.id === drag.elementId
          ? bumpEl({
              ...el,
              points: pts,
              width: Math.abs(dx),
              height: Math.abs(dy),
              endBinding: endSnap ? { elementId: endSnap.elementId, fixedPoint: endSnap.fixedPoint } : null,
            })
          : el,
      );
      elementsRef.current = nextEls;
      setElements(nextEls);
      emitLiveChange();
      return;
    }

    if (drag.kind === "draw_shape") {
      let dx = pt.x - drag.startX;
      let dy = pt.y - drag.startY;
      if (e.shiftKey) {
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        dx = dx < 0 ? -side : side;
        dy = dy < 0 ? -side : side;
      }
      const x = dx < 0 ? drag.startX + dx : drag.startX;
      const y = dy < 0 ? drag.startY + dy : drag.startY;
      const w = Math.max(4, Math.abs(dx));
      const h = Math.max(4, Math.abs(dy));
      const nextEls = elementsRef.current.map((el) =>
        el.id === drag.elementId ? bumpEl({ ...el, x, y, width: w, height: h }) : el,
      );
      elementsRef.current = nextEls;
      setElements(nextEls);
      emitLiveChange();
    }
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    setMarquee(null);
    setSnapAnchor(null);
    if (!drag) return;

    if (drag.kind === "move" && drag.moved) {
      // Free text dragged out of the box it was written in stops following it.
      const leaves = (el: CanvasElement) => {
        if (el.type !== "text" || !el.frameId || el.containerId) return false;
        if (!drag.origElements.has(el.id) || drag.origElements.has(el.frameId)) return false;
        const box = elementsRef.current.find((b) => b.id === el.frameId);
        return Boolean(box) && !contains(box!, el);
      };
      if (elementsRef.current.some(leaves)) {
        elementsRef.current = elementsRef.current.map((el) => (leaves(el) ? bumpEl({ ...el, frameId: null }) : el));
        setElements(elementsRef.current);
      }
      undoStackRef.current.push(
        elementsRef.current.map((el) => drag.origElements.get(el.id) ?? el),
      );
      onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
      return;
    }

    if (drag.kind === "draw_shape") {
      // If user clicked without dragging, give a sensible default size
      const target = elementsRef.current.find((e) => e.id === drag.elementId);
      let finalEls = elementsRef.current;
      if (target && target.width < 12 && target.height < 12) {
        const defW = target.type === "sticky" ? 160 : target.type === "frame" ? 360 : 140;
        const defH = target.type === "sticky" ? 140 : target.type === "frame" ? 240 : 88;
        finalEls = elementsRef.current.map((el) =>
          el.id === drag.elementId ? bumpEl({ ...el, width: defW, height: defH }) : el,
        );
      }
      elementsRef.current = finalEls;
      setElements(finalEls);
      appStateRef.current = {
        ...appStateRef.current,
        activeTool: { type: "selection" },
        selectedElementIds: { [drag.elementId]: true },
      };
      setAppState(appStateRef.current);
      activeToolRef.current = "selection";
      setActiveToolState("selection");
      onChangeRef.current?.(finalEls, appStateRef.current, filesRef.current);
      return;
    }

    if (drag.kind === "draw_linear") {
      // Record boundElements on connected shapes so moving/deleting shapes keeps bindings consistent.
      const linear = elementsRef.current.find((el) => el.id === drag.elementId);
      const boundTargets = new Set<string>();
      if (linear?.startBinding?.elementId) boundTargets.add(linear.startBinding.elementId);
      if (linear?.endBinding?.elementId) boundTargets.add(linear.endBinding.elementId);
      if (boundTargets.size > 0) {
        const nextEls = elementsRef.current.map((el) => {
          if (!boundTargets.has(el.id)) return el;
          const prevBound = el.boundElements ?? [];
          if (prevBound.some((b) => b.id === drag.elementId)) return el;
          return { ...el, boundElements: [...prevBound, { id: drag.elementId, type: "arrow" as const }] };
        });
        elementsRef.current = nextEls;
        setElements(nextEls);
      }
      activeToolRef.current = "selection";
      setActiveToolState("selection");
      appStateRef.current = {
        ...appStateRef.current,
        activeTool: { type: "selection" },
        selectedElementIds: { [drag.elementId]: true },
      };
      setAppState(appStateRef.current);
      onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
      return;
    }

    if (drag.kind === "draw_freedraw") {
      // Normalize freedraw origin so x, y is top-left and all points are >= 0
      const normalized = elementsRef.current.map((el) => {
        if (el.id !== drag.elementId || !el.points || el.points.length === 0) return el;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const [px, py] of el.points) {
          minX = Math.min(minX, px);
          minY = Math.min(minY, py);
          maxX = Math.max(maxX, px);
          maxY = Math.max(maxY, py);
        }
        if (minX === 0 && minY === 0) return el;
        return {
          ...el,
          x: el.x + minX,
          y: el.y + minY,
          width: Math.max(1, maxX - minX),
          height: Math.max(1, maxY - minY),
          points: el.points.map(([px, py]) => [px - minX, py - minY] as const),
        };
      });
      elementsRef.current = normalized;
      setElements(normalized);
      onChangeRef.current?.(normalized, appStateRef.current, filesRef.current);
      return;
    }

    if (drag.kind === "erase" || drag.kind === "resize" || drag.kind === "marquee" || drag.kind === "pan") {
      onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    // The user takes the camera: stop any running camera animation.
    if (cameraAnimRef.current !== null) {
      cancelAnimationFrame(cameraAnimRef.current);
      cameraAnimRef.current = null;
    }
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const rect = containerRef.current?.getBoundingClientRect();
      const sx = e.clientX - (rect?.left ?? 0);
      const sy = e.clientY - (rect?.top ?? 0);
      const prevZoom = appStateRef.current.zoom.value || 1;
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      const nextZoom = Math.max(0.1, Math.min(4, Number((prevZoom * factor).toFixed(3))));
      const wx = sx / prevZoom - appStateRef.current.scrollX;
      const wy = sy / prevZoom - appStateRef.current.scrollY;
      appStateRef.current = {
        ...appStateRef.current,
        zoom: { value: nextZoom },
        scrollX: sx / nextZoom - wx,
        scrollY: sy / nextZoom - wy,
      };
      setAppState(appStateRef.current);
      onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
      return;
    }
    const z = appStateRef.current.zoom.value || 1;
    appStateRef.current = {
      ...appStateRef.current,
      scrollX: appStateRef.current.scrollX - e.deltaX / z,
      scrollY: appStateRef.current.scrollY - e.deltaY / z,
    };
    setAppState(appStateRef.current);
    onChangeRef.current?.(elementsRef.current, appStateRef.current, filesRef.current);
  };

  const handleDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (viewModeEnabled) return;
    const pt = screenToWorld(e.clientX, e.clientY);
    const hit = [...visibleElements]
      .reverse()
      .find((el) => !(el.type === "text" && el.containerId) && hitTestElement(el, pt.x, pt.y));
    if (hit) {
      if (hit.type !== "freedraw" && hit.type !== "image" && hit.type !== "line" && hit.type !== "arrow") {
        // A diagram group keeps its title on double-click; T writes inside it.
        const titled = elementsRef.current.some((el) => !el.isDeleted && el.type === "text" && el.containerId === hit.id);
        if (titled) openTextEditorFor(hit);
        else writeAt(pt, hit);
      }
      return;
    }
    startFreeText(pt);
  };

  const zoom = appState.zoom.value || 1;
  const cursorClass =
    activeTool === "hand" || spaceDown
      ? "cursor-grab active:cursor-grabbing"
      : activeTool === "selection"
        ? "cursor-default"
        : activeTool === "text"
          ? "cursor-text"
          : "cursor-crosshair";
  // Free text is typed straight onto the board, so its editor grows with it.
  const wrappedHeight = editingText?.wrapped
    ? wrapLines(editingText.value, editingText.width, editingText.fontSize, editingText.fontFamily).length * editingText.fontSize * 1.3
    : 0;
  const editorTop = !editingText
    ? 0
    : editingText.wrapped && !editingText.wrapped.top
      ? editingText.y + Math.max(0, (editingText.height - wrappedHeight) / 2)
      : editingText.y;
  const freeSize = editingText && !editingText.isBound ? freeTextSize(editingText.value, editingText.fontSize) : null;

  return (
    <div
      ref={containerRef}
      data-testid="sketch-canvas-host"
      data-grid={gridStyle}
      onWheel={handleWheel}
      className={`ihd-canvas relative h-full w-full overflow-hidden select-none ${cursorClass}`}
    >
      <svg
        className="h-full w-full touch-none"
        onPointerDown={handlePointerDown}
        onMouseDown={(e) => {
          // The browser's default here would blur the editor that just opened.
          if (openedEditorRef.current) e.preventDefault();
          openedEditorRef.current = false;
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={handleDoubleClick}
      >
        <g transform={`scale(${zoom}) translate(${appState.scrollX}, ${appState.scrollY})`}>
          <CanvasElements
            elements={visibleElements}
            files={files}
            editingId={editingText?.elementId ?? null}
            initialIds={initialIds}
          />

          {/* Selection bounding box + 8 resize handles */}
          {selectionBox && !viewModeEnabled && (!editingText || editingText.isBound) && (
            <g>
              <rect
                x={selectionBox.x - 4}
                y={selectionBox.y - 4}
                width={selectionBox.width + 8}
                height={selectionBox.height + 8}
                fill="none"
                className="ihd-sel"
                rx={6 / zoom}
                strokeWidth={2 / zoom}
              />
              {(
                [
                  ["nw", selectionBox.x - 4, selectionBox.y - 4],
                  ["n", selectionBox.x + selectionBox.width / 2, selectionBox.y - 4],
                  ["ne", selectionBox.x + selectionBox.width + 4, selectionBox.y - 4],
                  ["e", selectionBox.x + selectionBox.width + 4, selectionBox.y + selectionBox.height / 2],
                  ["se", selectionBox.x + selectionBox.width + 4, selectionBox.y + selectionBox.height + 4],
                  ["s", selectionBox.x + selectionBox.width / 2, selectionBox.y + selectionBox.height + 4],
                  ["sw", selectionBox.x - 4, selectionBox.y + selectionBox.height + 4],
                  ["w", selectionBox.x - 4, selectionBox.y + selectionBox.height / 2],
                ] as const
              ).map(([handle, hx, hy]) => {
                const hs = 7 / zoom;
                return (
                  <rect
                    key={handle}
                    x={hx - hs / 2}
                    y={hy - hs / 2}
                    width={hs}
                    height={hs}
                    rx={1.5 / zoom}
                    strokeWidth={1.5 / zoom}
                    className="ihd-sel-handle cursor-pointer"
                    onPointerDown={(ev) => {
                      ev.stopPropagation();
                      ev.currentTarget.ownerSVGElement?.setPointerCapture(ev.pointerId);
                      const pt = screenToWorld(ev.clientX, ev.clientY);
                      const origMap = new Map<string, CanvasElement>();
                      for (const selEl of selectedList) {
                        if (!selEl.locked) origMap.set(selEl.id, { ...selEl });
                        for (const child of elementsRef.current) {
                          if (!child.isDeleted && child.type === "text" && child.containerId === selEl.id) {
                            origMap.set(child.id, { ...child });
                          }
                        }
                      }
                      dragRef.current = {
                        kind: "resize",
                        handle,
                        startX: pt.x,
                        startY: pt.y,
                        origBox: {
                          x: selectionBox.x,
                          y: selectionBox.y,
                          w: selectionBox.width,
                          h: selectionBox.height,
                        },
                        origElements: origMap,
                      };
                    }}
                  />
                );
              })}
            </g>
          )}

          {/* Marquee selection rectangle */}
          {marquee && (
            <rect
              x={marquee.x}
              y={marquee.y}
              width={marquee.w}
              height={marquee.h}
              className="ihd-marquee"
              strokeWidth={1 / zoom}
            />
          )}

          {/* Snap port indicator for connectors */}
          {snapAnchor && (
            <circle
              cx={snapAnchor.x}
              cy={snapAnchor.y}
              r={5.5 / zoom}
              strokeWidth={2 / zoom}
              className="ihd-sel-handle"
            />
          )}

          {/* Laser pointer fading trail */}
          {laserPoints.length > 1 && (
            <path
              d={buildSmoothFreehandPath(laserPoints.map((p) => [p.x, p.y] as const))}
              fill="none"
              className="stroke-accent"
              strokeWidth={3 / zoom}
              strokeLinecap="round"
              strokeOpacity={0.8}
            />
          )}
        </g>
      </svg>

      {/* Inline text editor overlay */}
      {editingText && (
        <textarea
          autoFocus
          aria-label="Text"
          placeholder={freeSize ? "Type anything" : undefined}
          wrap={freeSize ? "off" : undefined}
          value={editingText.value}
          onChange={(e) => setEditingText({ ...editingText, value: e.target.value })}
          onBlur={commitInlineText}
          onKeyDown={(e) => {
            if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key === "Enter")) {
              e.preventDefault();
              commitInlineText();
            }
          }}
          style={{
            left: (editingText.x + appState.scrollX) * zoom,
            top: (editorTop + appState.scrollY) * zoom,
            ...(editingText.wrapped
              ? { width: editingText.width * zoom, height: wrappedHeight * zoom, lineHeight: 1.3 }
              : freeSize
                ? { width: Math.max(freeSize.width, 160) * zoom, height: freeSize.height * zoom, lineHeight: 1.25 }
                : { width: Math.max(80, editingText.width * zoom), minHeight: Math.max(28, editingText.height * zoom) }),
            fontSize: editingText.fontSize * zoom,
            fontFamily: fontStackForFamily(editingText.fontFamily),
            textAlign: editingText.textAlign,
            color: editingText.color,
          }}
          className={
            freeSize || editingText.wrapped
              ? "absolute z-20 resize-none overflow-hidden bg-transparent p-0 caret-accent outline-none placeholder:text-ink-4"
              : "absolute z-20 resize-none rounded border border-accent bg-panel/90 p-1 outline-none"
          }
        />
      )}
    </div>
  );
}
