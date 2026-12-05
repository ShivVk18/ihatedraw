"use client";

/**
 * Drawing engine: hosts the Outpost vector canvas (SketchCanvas)
 * and owns autosave, file uploads, thumbnails and export for one drawing. It
 * knows nothing about folders or the workspace store — it talks to the outside
 * world through props.
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  AppState,
  BinaryFileData,
  BinaryFiles,
  CanvasElement,
  SketchCanvasAPI,
} from "@outpost/core/canvas-types";
import { ApiError, api } from "@/lib/api-client";
import type { DrawingDTO, DrawingMetaDTO, SceneData } from "@outpost/core/contracts";
import { SaveConflictError, SaveQueue, type SaveStatus } from "./save-queue";
import { referencedFileIds, sceneFingerprint, toSceneData } from "./scene";
import { uploadNewFiles } from "./files";
import { exportJson, exportPng, exportSvg, renderThumbnail, type SceneSource } from "./io";
import { SketchCanvas, type GridStyle } from "./SketchCanvas";
import { toAppStatePatch } from "./pen-properties";
import { LeftToolbar, type CanvasToolType } from "./LeftToolbar";
import { CanvasControls } from "./CanvasControls";
import { SelectionBar, type AiContextAction } from "./SelectionBar";
import { RightInspector } from "./RightInspector";
import { VisualHistoryDrawer } from "./VisualHistoryDrawer";
import { createLocalSnapshot, markDrawingSynced, queueOfflineSync, saveLocalDrawing } from "@/local/persistence";
import { AIStudioPanel } from "@/ai/AIStudioPanel";
import { AICommandPalette } from "@/ai/AICommandPalette";
import { AskSketchAIBar } from "@/ai/AskSketchAIBar";
import { AICursorOverlay } from "@/ai/AICursorOverlay";
import type { AICursorState } from "@outpost/ai/construction-controller";
import { CanvasCommandExecutor, type CommandExecutionResult } from "@outpost/ai/commands/executor";
import { parseDeterministicCommand } from "@outpost/ai/commands/local-parser";
import { planCanvasCommandWithLLM } from "@outpost/ai/commands/llm-planner";
import type { CanvasCommand } from "@outpost/ai/commands/schema";
import { useBYOKStore } from "@/ai/key-store";
import type { AIGenerationMode } from "@outpost/ai/schema";
import { YjsCollabRoom, type AwarenessPeer } from "@outpost/canvas-kit/collab/yjs-room";
import { LiveCursors } from "@outpost/canvas-kit/collab/LiveCursors";
import { CanvasSectionTags, SpecDocPanel, useSpecState } from "./SpecDocPanel";
import { cn } from "@outpost/ui/lib/utils";
import { canvasColors } from "@outpost/ui/tokens";
import { createCanvasHandle, type CanvasHandleController } from "@outpost/canvas-kit/handle-adapter";
import type { CanvasHandle } from "@outpost/canvas-kit/handle";
import { CanvasHandleProvider } from "@outpost/canvas-kit/handle-provider";
import { realtimeAuth } from "@/lib/platform/realtime";

const AUTOSAVE_DEBOUNCE_MS = 800;
const DEFAULT_CANVAS_BACKGROUND = "transparent";
const THUMBNAIL_DELAY_MS = 2000;

interface Snapshot {
  sceneData: SceneData;
  files: BinaryFiles;
}

export interface DrawingEditorHandle {
  flush(): Promise<void>;
  forceOverwrite(): Promise<void>;
  retry(): Promise<void>;
  hasUnsavedChanges(): boolean;
  exportAs(format: "png" | "svg" | "json"): Promise<void>;
  getSceneElements(): readonly CanvasElement[];
  getSelectedElements(): readonly CanvasElement[];
  applyElements(newElements: CanvasElement[], mode?: "append" | "replace_selected"): void;
}

export type CanvasMode = "canvas" | "board" | "slides";

/** Which panels the board shows: canvas only, canvas + spec doc, or spec doc only. */
export type BoardView = "canvas" | "split" | "doc";

export interface DrawingEditorProps {
  drawing: DrawingDTO;
  initialFiles: BinaryFiles | BinaryFileData[];
  theme: "light" | "dark";
  canvasMode?: CanvasMode;
  view?: BoardView;
  /** Last saved time, shown in the spec doc meta line. */
  updatedAt?: string;
  saving?: boolean;
  /** Prefills the AI panel once on mount (e.g. a prompt sent from Home). */
  initialAiPrompt?: string;
  readOnly?: boolean;
  historyOpen?: boolean;
  onCloseHistory?: () => void;
  commentsOpen?: boolean;
  onCloseComments?: () => void;
  visibility?: "PRIVATE" | "SHARED";
  shareToken?: string | null;
  aiOpen?: boolean;
  onToggleAi?: () => void;
  onAiContextAction?: (action: AiContextAction, selected: readonly CanvasElement[]) => void;
  onPeersChange?: (peers: AwarenessPeer[]) => void;
  onStatusChange: (status: SaveStatus, error?: unknown) => void;
  /** Called after a successful save or thumbnail update with fresh metadata. */
  onMetaChange: (patch: Partial<DrawingMetaDTO> & { id: string }) => void;
  /** Called when the canvas goes from empty to non-empty or back. */
  onEmptyChange?: (empty: boolean) => void;
}

export const DrawingEditor = forwardRef<DrawingEditorHandle, DrawingEditorProps>(
  function DrawingEditor(
    {
      drawing,
      initialFiles,
      theme,
      canvasMode = "canvas",
      view = "split",
      updatedAt,
      saving = false,
      initialAiPrompt,
      readOnly = false,
      historyOpen = false,
      onCloseHistory,
      visibility = "PRIVATE",
      shareToken = null,
      aiOpen = false,
      onToggleAi,
      onAiContextAction,
      onPeersChange,
      onStatusChange,
      onMetaChange,
      onEmptyChange,
    },
    ref,
  ) {
    const apiRef = useRef<SketchCanvasAPI | null>(null);
    const lastFingerprint = useRef<string | null>(null);
    const uploadedFiles = useRef(new Set(drawing.fileIds));
    const thumbTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const hasThumbnail = useRef(drawing.thumbnailUrl !== null);
    /**
     * Latest scene seen via onChange. Needed at unmount: the canvas (a child
     * component) clears its scene before our effect cleanups run.
     */
    const lastScene = useRef<SceneSource | null>(null);
    const callbacks = useRef({ onStatusChange, onMetaChange, onEmptyChange });
    callbacks.current = { onStatusChange, onMetaChange, onEmptyChange };
    const wasEmpty = useRef<boolean | null>(null);

    const [activeTool, setActiveTool] = useState<string>("selection");
    const [penStrokeWidth, setPenStrokeWidth] = useState<number>(2);
    const [penStrokeColor, setPenStrokeColor] = useState<string>(canvasColors.ink);
    const [penOpacity, setPenOpacity] = useState<number>(100);
    const [zoom, setZoom] = useState<number>(1);
    const [viewport, setViewport] = useState<{ scrollX: number; scrollY: number; zoom: number }>({
      scrollX: 0,
      scrollY: 0,
      zoom: 1,
    });
    const [aiCursor, setAiCursor] = useState<AICursorState>({ visible: false, x: 0, y: 0, action: "" });
    // Canvas handle (contract B.3) for the AI engine and board UI.
    const canvasPanelRef = useRef<HTMLDivElement>(null);
    const handleControllerRef = useRef<CanvasHandleController | null>(null);
    const [canvasHandle, setCanvasHandle] = useState<CanvasHandle | null>(null);
    const [handleBusy, setHandleBusy] = useState<{ busy: boolean; status?: string }>({ busy: false });
    const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
    const [gridStyle, setGridStyle] = useState<GridStyle>("none");
    const [aiInitialMode, setAiInitialMode] = useState<AIGenerationMode | undefined>(initialAiPrompt ? "diagram" : undefined);
    const [aiInitialPrompt, setAiInitialPrompt] = useState<string | undefined>(initialAiPrompt);
    const [aiPaletteOpen, setAiPaletteOpen] = useState(false);
    const [, setCommandStatus] = useState<CommandExecutionResult | null>(null);
    const lastAiElementIdsRef = useRef<string[]>([]);
    const pendingAmbiguousCommandRef = useRef<CanvasCommand | null>(null);
    const [peers, setPeers] = useState<AwarenessPeer[]>([]);
    const collabRef = useRef<YjsCollabRoom | null>(null);
    const [canvasElements, setCanvasElements] = useState<readonly CanvasElement[]>(
      () => drawing.sceneData.elements as unknown as CanvasElement[],
    );

    const drawingId = drawing.id;

    // Latest server version, shared across queue instances (StrictMode remounts).
    const versionRef = useRef(drawing.version);
    const queueRef = useRef<SaveQueue<Snapshot> | null>(null);

    const createQueue = () =>
      new SaveQueue<Snapshot>({
        initialVersion: versionRef.current,
        debounceMs: AUTOSAVE_DEBOUNCE_MS,
        onStatusChange: (s, e) => callbacks.current.onStatusChange(s, e),
        save: async (snap, baseVersion, force) => {
          // Upload images first so the saved scene never references a missing file.
          const used = referencedFileIds(snap.sceneData.elements as unknown as CanvasElement[]);
          try {
            await uploadNewFiles(drawingId, snap.files, uploadedFiles.current, used);
          } catch (uploadErr) {
            throw new Error(
              uploadErr instanceof Error ? `Image upload failed: ${uploadErr.message}` : "Couldn’t upload image attachment.",
            );
          }
          try {
            const res = await api.saveScene(drawingId, { baseVersion, sceneData: snap.sceneData, force });
            versionRef.current = res.version;
            void markDrawingSynced(drawingId, res.version);
            callbacks.current.onMetaChange({ id: drawingId, version: res.version, updatedAt: res.updatedAt });
            return res;
          } catch (err) {
            if (err instanceof ApiError && err.code === "VERSION_CONFLICT") {
              const v = (err.details as { currentVersion?: number } | undefined)?.currentVersion;
              throw new SaveConflictError(v ?? null);
            }
            void queueOfflineSync(drawingId, baseVersion, snap.sceneData);
            throw err;
          }
        },
        onSaved: () => scheduleThumbnail(),
      });

    /** The live queue; created lazily so it always exists while mounted. */
    const getQueue = () => (queueRef.current ??= createQueue());

    const currentScene = useCallback((): SceneSource | null => {
      const ex = apiRef.current;
      if (!ex) return null;
      return {
        elements: ex.getSceneElementsIncludingDeleted(),
        appState: ex.getAppState(),
        files: ex.getFiles(),
      };
    }, []);

    const captureSnapshot = useCallback((): Snapshot | null => {
      const scene = currentScene();
      if (!scene) return null;
      return { sceneData: toSceneData(scene.elements, scene.appState), files: scene.files };
    }, [currentScene]);

    async function updateThumbnail(scene: SceneSource) {
      try {
        const png = await renderThumbnail(scene);
        if (!png) return;
        const meta = await api.putThumbnail(drawingId, png);
        hasThumbnail.current = true;
        callbacks.current.onMetaChange({ id: drawingId, thumbnailUrl: meta.thumbnailUrl });
      } catch (err) {
        console.warn("Thumbnail update failed", err); // non-critical
      }
    }

    function scheduleThumbnail() {
      if (thumbTimer.current) clearTimeout(thumbTimer.current);
      thumbTimer.current = setTimeout(() => {
        thumbTimer.current = null;
        const scene = currentScene();
        if (scene) void updateThumbnail(scene);
      }, THUMBNAIL_DELAY_MS);
    }

    /** Renders a pending thumbnail right away (used when leaving the editor). */
    function flushThumbnail() {
      if (!thumbTimer.current) return;
      clearTimeout(thumbTimer.current);
      thumbTimer.current = null;
      const scene = currentScene();
      if (scene) void updateThumbnail(scene);
    }

    // Attach Yjs CRDT room only when the document is in SHARED mode.
    useEffect(() => {
      if (visibility !== "SHARED") {
        collabRef.current?.destroy();
        collabRef.current = null;
        setPeers([]);
        onPeersChange?.([]);
        return;
      }

      const wsUrl = process.env.NEXT_PUBLIC_COLLAB_WS_URL ?? "ws://localhost:1234";
      const auth = realtimeAuth(drawingId, shareToken);
      const room = new YjsCollabRoom({
        drawingId,
        wsUrl,
        token: auth.token,
        documentName: auth.documentName,
        userName: "Collaborator",
        onRemoteElements: (remoteElements) => {
          if (remoteElements.length > 0) {
            apiRef.current?.updateScene({ elements: remoteElements });
          }
        },
        onPeersChange: (nextPeers) => {
          setPeers(nextPeers);
          onPeersChange?.(nextPeers);
        },
      });
      collabRef.current = room;

      return () => {
        room.destroy();
        if (collabRef.current === room) collabRef.current = null;
      };
    }, [drawingId, visibility, shareToken, onPeersChange]);

    // Own the queue's lifecycle: flush on tab hide / unmount, warn before
    // closing with unsaved changes. Each mount gets a fresh, live queue.
    useEffect(() => {
      const queue = getQueue();
      const onVisibility = () => {
        if (document.visibilityState === "hidden") void queue.flush().then(flushThumbnail);
      };
      const onBeforeUnload = (e: BeforeUnloadEvent) => {
        if (!queue.hasUnsavedChanges) return;
        void queue.flush();
        e.preventDefault();
      };
      const onOnline = () => {
        void queue.retry();
      };
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("beforeunload", onBeforeUnload);
      window.addEventListener("online", onOnline);
      return () => {
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("beforeunload", onBeforeUnload);
        window.removeEventListener("online", onOnline);
        if (queueRef.current === queue) queueRef.current = null;
        const scene = lastScene.current;
        void queue.flush().finally(() => {
          queue.dispose();
          if (thumbTimer.current && scene) {
            clearTimeout(thumbTimer.current);
            thumbTimer.current = null;
            void updateThumbnail(scene);
          }
        });
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [drawingId]);

    useImperativeHandle(
      ref,
      () => ({
        flush: () => getQueue().flush(),
        retry: () => getQueue().retry(),
        hasUnsavedChanges: () => getQueue().hasUnsavedChanges,
        forceOverwrite: async () => {
          const snap = captureSnapshot();
          if (snap) await getQueue().forceOverwrite(snap);
        },
        exportAs: async (format) => {
          const scene = currentScene();
          if (!scene) return;
          if (format === "png") await exportPng(scene, drawing.title);
          else if (format === "svg") await exportSvg(scene, drawing.title);
          else await exportJson(scene, drawing.title);
        },
        getSceneElements: () => apiRef.current?.getSceneElements() ?? [],
        getSelectedElements: () => {
          const ex = apiRef.current;
          if (!ex) return [];
          const sel = ex.getAppState().selectedElementIds ?? {};
          return ex.getSceneElements().filter((el) => !el.isDeleted && sel[el.id]);
        },
        applyElements: (newElements, mode = "append") => {
          const ex = apiRef.current;
          if (!ex) return;
          const existing = ex.getSceneElements();
          const sel = ex.getAppState().selectedElementIds ?? {};
          const merged =
            mode === "replace_selected"
              ? [...existing.filter((el) => !sel[el.id]), ...newElements]
              : [...existing, ...newElements];
          const nextSelected = Object.fromEntries(newElements.map((el) => [el.id, true as const]));
          ex.updateScene({
            elements: merged,
            appState: { selectedElementIds: nextSelected },
          });
          ex.scrollToContent(newElements, { fitToContent: true, animate: true });
        },
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [captureSnapshot, currentScene, drawing.title],
    );

    const initialData = useMemo(
      () => ({
        elements: drawing.sceneData.elements as unknown as CanvasElement[],
        // Default to neutral graphite stroke on warm drafting paper.
        appState: {
          viewBackgroundColor: DEFAULT_CANVAS_BACKGROUND,
          currentItemStrokeColor: canvasColors.ink,
          currentItemRoughness: 0,
          currentItemFontFamily: 2,
          ...(drawing.sceneData.appState as Partial<AppState>),
        },
        files: (Array.isArray(initialFiles)
          ? Object.fromEntries(initialFiles.map((f) => [f.id, f]))
          : initialFiles) as BinaryFiles,
        scrollToContent: drawing.sceneData.appState.scrollX === undefined,
      }),
      // Initial data is read once per drawing.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [drawingId],
    );

    const handleChange = useCallback(
      (elements: readonly CanvasElement[], appState: AppState, files: BinaryFiles) => {
        lastScene.current = { elements, appState, files };
        handleControllerRef.current?.notify("change");
        handleControllerRef.current?.notify("selection");

        const toolType = appState.activeTool?.type ?? "selection";
        setActiveTool((prev) => (prev === toolType ? prev : toolType));

        const nextZoom = appState.zoom?.value ?? 1;
        setZoom((prev) => (Math.abs(prev - nextZoom) < 0.005 ? prev : nextZoom));

        const nextScrollX = appState.scrollX ?? 0;
        const nextScrollY = appState.scrollY ?? 0;
        setViewport((prev) =>
          Math.abs(prev.scrollX - nextScrollX) < 0.5 &&
          Math.abs(prev.scrollY - nextScrollY) < 0.5 &&
          Math.abs(prev.zoom - nextZoom) < 0.005
            ? prev
            : { scrollX: nextScrollX, scrollY: nextScrollY, zoom: nextZoom },
        );

        const nextSel = appState.selectedElementIds ?? {};
        setSelectedIds((prev) => {
          const prevKeys = Object.keys(prev).filter((k) => prev[k]);
          const nextKeys = Object.keys(nextSel).filter((k) => nextSel[k]);
          if (prevKeys.length === nextKeys.length && prevKeys.every((k, i) => k === nextKeys[i])) return prev;
          return { ...nextSel };
        });

        const empty = !elements.some((el) => !el.isDeleted);
        if (empty !== wasEmpty.current) {
          wasEmpty.current = empty;
          callbacks.current.onEmptyChange?.(empty);
        }
        const fp = sceneFingerprint(elements, appState, files);
        // The canvas emits no onChange for an empty board on load, so on a new
        // board the first onChange is already the user's first shape: save it.
        const loadedEmpty = !drawing.sceneData.elements.some((el) => !(el as { isDeleted?: boolean }).isDeleted);
        if (lastFingerprint.current === null && !(loadedEmpty && !empty)) {
          // First onChange reflects the loaded scene, not a user edit.
          lastFingerprint.current = fp;
          setCanvasElements(elements);
          // Backfill a missing thumbnail (e.g. the tab closed before it rendered).
          if (!hasThumbnail.current && elements.some((el) => !el.isDeleted)) scheduleThumbnail();
          return;
        }
        if (fp === lastFingerprint.current) return;
        lastFingerprint.current = fp;
        setCanvasElements(elements);
        collabRef.current?.syncLocalElements(elements);
        const sceneData = toSceneData(elements, appState);
        void saveLocalDrawing({
          id: drawingId,
          title: drawing.title,
          folderId: drawing.folderId,
          visibility,
          sceneData,
          version: versionRef.current,
          dirty: true,
        });
        getQueue().schedule({ sceneData, files });
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [],
    );

    const handleSelectTool = useCallback((tool: CanvasToolType) => {
      const ex = apiRef.current;
      if (!ex) return;
      if (tool === "marker") {
        const markerWidth = penStrokeWidth === 2 ? 4 : penStrokeWidth;
        const markerOpacity = 60;
        setPenStrokeWidth(markerWidth);
        setPenOpacity(markerOpacity);
        ex.updateScene({
          appState: {
            currentItemStrokeWidth: markerWidth,
            currentItemStrokeColor: penStrokeColor,
            currentItemOpacity: markerOpacity,
          },
        });
        ex.setActiveTool({ type: "marker" });
        setActiveTool("marker");
        return;
      }
      if (tool === "connector") {
        ex.updateScene({ appState: { currentItemArrowType: "elbow" } });
        ex.setActiveTool({ type: "connector" });
        setActiveTool("connector");
        return;
      }
      if (tool === "freedraw") {
        setPenOpacity(100);
        ex.updateScene({
          appState: {
            currentItemStrokeWidth: penStrokeWidth,
            currentItemStrokeColor: penStrokeColor,
            currentItemOpacity: 100,
          },
        });
      }
      ex.setActiveTool({ type: tool });
      setActiveTool(tool);
    }, [penStrokeColor, penStrokeWidth]);

    const handleZoomDelta = useCallback((delta: number) => {
      const ex = apiRef.current;
      if (!ex) return;
      const current = ex.getAppState().zoom.value;
      const next = Math.min(4, Math.max(0.1, Number((current + delta).toFixed(2))));
      ex.updateScene({ appState: { zoom: { value: next as never } } });
    }, []);

    const handleZoomReset = useCallback(() => {
      const ex = apiRef.current;
      if (!ex) return;
      ex.updateScene({ appState: { zoom: { value: 1 as never } } });
    }, []);

    const handleFitToContent = useCallback(() => {
      const ex = apiRef.current;
      if (!ex) return;
      const els = ex.getSceneElements().filter((e) => !e.isDeleted);
      if (els.length > 0) ex.scrollToContent(els, { fitToContent: true, animate: true });
    }, []);

    const handleDeleteSelected = useCallback(() => {
      const ex = apiRef.current;
      if (!ex) return;
      const sel = ex.getAppState().selectedElementIds ?? {};
      const updated = ex.getSceneElements().map((el) => (sel[el.id] ? { ...el, isDeleted: true } : el));
      ex.updateScene({ elements: updated, appState: { selectedElementIds: {} }, captureUpdate: "IMMEDIATELY" });
    }, []);

    const handleUpdateSelected = useCallback((patch: Record<string, unknown>) => {
      const ex = apiRef.current;
      if (!ex) return;
      const sel = ex.getAppState().selectedElementIds ?? {};
      const updated = ex.getSceneElements().map((el) => {
        if (!sel[el.id] || el.isDeleted) return el;
        let nextPoints = el.points;
        if ("elbowed" in patch && (el.type === "arrow" || el.type === "line") && el.points && el.points.length >= 2) {
          const p0 = el.points[0]!;
          const pLast = el.points[el.points.length - 1]!;
          if (patch.elbowed) {
            const dx = pLast[0] - p0[0];
            const dy = pLast[1] - p0[1];
            nextPoints =
              Math.abs(dy) >= Math.abs(dx)
                ? [p0, [p0[0], p0[1] + dy / 2], [pLast[0], p0[1] + dy / 2], pLast]
                : [p0, [p0[0] + dx / 2, p0[1]], [p0[0] + dx / 2, pLast[1]], pLast];
          } else {
            nextPoints = [p0, pLast];
          }
        }
        return {
          ...el,
          ...patch,
          ...(nextPoints !== el.points ? { points: nextPoints } : {}),
          version: el.version + 1,
          updated: Date.now(),
        } as CanvasElement;
      });
      ex.updateScene({ elements: updated, captureUpdate: "IMMEDIATELY" });
    }, []);

    const handleReorderSelected = useCallback((direction: "forward" | "backward") => {
      const ex = apiRef.current;
      if (!ex) return;
      const sel = ex.getAppState().selectedElementIds ?? {};
      const elements = [...ex.getSceneElements()];
      if (direction === "forward") {
        for (let i = elements.length - 2; i >= 0; i--) {
          if (sel[elements[i].id] && !sel[elements[i + 1].id]) {
            [elements[i], elements[i + 1]] = [elements[i + 1], elements[i]];
          }
        }
      } else {
        for (let i = 1; i < elements.length; i++) {
          if (sel[elements[i].id] && !sel[elements[i - 1].id]) {
            [elements[i], elements[i - 1]] = [elements[i - 1], elements[i]];
          }
        }
      }
      ex.updateScene({ elements, captureUpdate: "IMMEDIATELY" });
    }, []);

    const handleAlignSelected = useCallback(
      (axis: "left" | "center-h" | "right" | "top" | "center-v" | "bottom") => {
        const ex = apiRef.current;
        if (!ex) return;
        const sel = ex.getAppState().selectedElementIds ?? {};
        const all = ex.getSceneElements();
        const selected = all.filter((el) => !el.isDeleted && sel[el.id]);
        if (selected.length < 2) return;

        const minX = Math.min(...selected.map((e) => e.x));
        const maxX = Math.max(...selected.map((e) => e.x + e.width));
        const minY = Math.min(...selected.map((e) => e.y));
        const maxY = Math.max(...selected.map((e) => e.y + e.height));
        const midX = (minX + maxX) / 2;
        const midY = (minY + maxY) / 2;

        const updated = all.map((el) => {
          if (!sel[el.id] || el.isDeleted) return el;
          let x = el.x;
          let y = el.y;
          if (axis === "left") x = minX;
          else if (axis === "center-h") x = midX - el.width / 2;
          else if (axis === "right") x = maxX - el.width;
          else if (axis === "top") y = minY;
          else if (axis === "center-v") y = midY - el.height / 2;
          else if (axis === "bottom") y = maxY - el.height;
          return { ...el, x, y, version: el.version + 1, updated: Date.now() } as CanvasElement;
        });
        ex.updateScene({ elements: updated, captureUpdate: "IMMEDIATELY" });
      },
      [],
    );

    const handleDistributeSelected = useCallback((axis: "horizontal" | "vertical") => {
      const ex = apiRef.current;
      if (!ex) return;
      const sel = ex.getAppState().selectedElementIds ?? {};
      const all = ex.getSceneElements();
      const selected = all.filter((el) => !el.isDeleted && sel[el.id]);
      if (selected.length < 3) return;

      const sorted = [...selected].sort((a, b) => (axis === "horizontal" ? a.x - b.x : a.y - b.y));
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const totalSpan =
        axis === "horizontal"
          ? last.x + last.width - first.x
          : last.y + last.height - first.y;
      const used = sorted.reduce((acc, e) => acc + (axis === "horizontal" ? e.width : e.height), 0);
      const gap = (totalSpan - used) / (sorted.length - 1);

      const posMap = new Map<string, number>();
      let cursor = axis === "horizontal" ? first.x : first.y;
      for (const el of sorted) {
        posMap.set(el.id, cursor);
        cursor += (axis === "horizontal" ? el.width : el.height) + gap;
      }

      const updated = all.map((el) => {
        const pos = posMap.get(el.id);
        if (pos === undefined) return el;
        return {
          ...el,
          ...(axis === "horizontal" ? { x: Math.round(pos) } : { y: Math.round(pos) }),
          version: el.version + 1,
          updated: Date.now(),
        } as CanvasElement;
      });
      ex.updateScene({ elements: updated, captureUpdate: "IMMEDIATELY" });
    }, []);

    const handleRemoveElementsById = useCallback((ids: string[]) => {
      const ex = apiRef.current;
      if (!ex) return;
      const idSet = new Set(ids);
      const updated = ex.getSceneElements().map((el) => (idSet.has(el.id) ? { ...el, isDeleted: true } : el));
      ex.updateScene({ elements: updated, appState: { selectedElementIds: {} }, captureUpdate: "IMMEDIATELY" });
    }, []);

    const handleUpsertAiElements = useCallback((batch: CanvasElement[], opts?: { follow?: boolean }) => {
      const ex = apiRef.current;
      if (!ex) return;
      const byId = new Map(batch.map((el) => [el.id, el]));
      const existing = ex.getSceneElements();
      const seen = new Set<string>();
      const updated = existing.map((el) => {
        const next = byId.get(el.id);
        if (next) {
          seen.add(el.id);
          return next;
        }
        return el;
      });
      const added = batch.filter((el) => !seen.has(el.id));
      const addedGroups = added.filter((el) => el.id.includes("_grp_") || el.id.includes("_grplbl_"));
      const addedForeground = added.filter((el) => !el.id.includes("_grp_") && !el.id.includes("_grplbl_"));
      ex.updateScene({
        elements: [...addedGroups, ...updated, ...addedForeground],
        captureUpdate: "NEVER",
      });
      if (added.length > 0 && opts?.follow !== false) {
        ex.scrollToContent(added, { fitToContent: false, animate: true });
      }
    }, []);

    /** Clear of the tool dock (left) and the agent composer (bottom). */
    const aiCanvasOffsets = useMemo(() => ({ left: 96, right: 32, top: 32, bottom: 104 }), []);

    /** Where the AI panel floats over the canvas, so fits can avoid it. */
    const aiPanelRect = useCallback(() => {
      if (typeof document === "undefined") return null;
      const panel = document.querySelector('[data-testid="ai-studio-panel"]');
      const host = document.querySelector('[data-testid="sketch-canvas-host"]');
      if (!panel || !host) return null;
      const p = panel.getBoundingClientRect();
      const h = host.getBoundingClientRect();
      return { x: p.left - h.left, y: p.top - h.top, width: p.width, height: p.height };
    }, []);

    /** Frames a diagram that is being drawn so the whole run stays in view. */
    const handleFrameAiElements = useCallback(
      (els: CanvasElement[]) => {
        apiRef.current?.scrollToContent(els, {
          fitToViewport: true,
          viewportZoomFactor: 0.9,
          minZoom: 0.45,
          maxZoom: 1,
          animate: true,
          duration: 400,
          canvasOffsets: aiCanvasOffsets,
          avoidRect: aiPanelRect(),
        });
      },
      [aiCanvasOffsets, aiPanelRect],
    );

    /**
     * Undo checkpoint taken when an AI run starts. Live updates and the final
     * commit don't push history, so one Undo removes the whole run.
     */
    const handleBeginAiRun = useCallback(() => {
      const ex = apiRef.current;
      if (!ex) return;
      // Clearing the selection also closes the inspector so the result is visible.
      ex.updateScene({
        elements: ex.getSceneElementsIncludingDeleted(),
        appState: { selectedElementIds: {} },
        captureUpdate: "IMMEDIATELY",
      });
    }, []);

    const handleCommitAiElements = useCallback((batch: CanvasElement[]) => {
      const ex = apiRef.current;
      if (!ex || batch.length === 0) return;
      const byId = new Map(batch.map((el) => [el.id, el]));
      const existing = ex.getSceneElements();
      const seen = new Set<string>();
      const updated = existing.map((el) => {
        const next = byId.get(el.id);
        if (next) {
          seen.add(el.id);
          return next;
        }
        return el;
      });
      const added = batch.filter((el) => !seen.has(el.id));
      const addedGroups = added.filter((el) => el.id.includes("_grp_") || el.id.includes("_grplbl_"));
      const addedForeground = added.filter((el) => !el.id.includes("_grp_") && !el.id.includes("_grplbl_"));
      lastAiElementIdsRef.current = batch.map((el) => el.id);
      // The undo checkpoint was taken at run start (handleBeginAiRun).
      ex.updateScene({
        elements: [...addedGroups, ...updated, ...addedForeground],
        captureUpdate: "NEVER",
      });
      ex.scrollToContent(batch, {
        fitToContent: true,
        fitToViewport: true,
        viewportZoomFactor: 0.92,
        minZoom: 0.45,
        maxZoom: 1,
        animate: true,
        duration: 400,
        canvasOffsets: aiCanvasOffsets,
        avoidRect: aiPanelRect(),
      });
    }, [aiCanvasOffsets, aiPanelRect]);

    const handleSelectGenerated = useCallback((ids: string[]) => {
      const ex = apiRef.current;
      if (!ex || ids.length === 0) return;
      const nextSelected = Object.fromEntries(ids.map((id) => [id, true as const]));
      ex.updateScene({ appState: { selectedElementIds: nextSelected } });
    }, []);

    const handleApplyAiElements = useCallback(
      (newElements: CanvasElement[], mode: "append" | "replace_selected" = "append") => {
        const ex = apiRef.current;
        if (!ex || newElements.length === 0) return;
        const existing = ex.getSceneElements();
        const sel = ex.getAppState().selectedElementIds ?? {};
        const merged =
          mode === "replace_selected"
            ? [...existing.filter((el) => !sel[el.id]), ...newElements]
            : [...existing, ...newElements];
        const nextSelected = Object.fromEntries(newElements.map((el) => [el.id, true as const]));
        lastAiElementIdsRef.current = newElements.map((el) => el.id);
        ex.updateScene({
          elements: merged,
          appState: { selectedElementIds: nextSelected },
          captureUpdate: "IMMEDIATELY",
        });
        ex.scrollToContent(newElements, { fitToContent: true, animate: true });
      },
      [],
    );

    const commandExecutorRef = useRef<CanvasCommandExecutor | null>(null);
    const getCommandExecutor = useCallback(() => {
      if (!commandExecutorRef.current) {
        commandExecutorRef.current = new CanvasCommandExecutor({
          getElements: () => apiRef.current?.getSceneElements() ?? [],
          getSelectedIds: () => apiRef.current?.getAppState().selectedElementIds ?? {},
          updateScene: ({ elements: nextEls, selectedIds: nextSel, captureUpdate }) => {
            const ex = apiRef.current;
            if (!ex) return;
            ex.updateScene({
              elements: nextEls,
              appState:
                nextSel !== undefined
                  ? {
                      selectedElementIds: Object.fromEntries(
                        Object.entries(nextSel)
                          .filter(([, v]) => v)
                          .map(([k]) => [k, true as const]),
                      ),
                    }
                  : undefined,
              captureUpdate: captureUpdate ?? "IMMEDIATELY",
            });
          },
          undo: () => collabRef.current?.undo() || apiRef.current?.undo() || false,
          redo: () => collabRef.current?.redo() || apiRef.current?.redo() || false,
          getLastAiElementIds: () => lastAiElementIdsRef.current,
          clearLastAiElementIds: () => {
            lastAiElementIdsRef.current = [];
          },
          onExpandSection: (targetIds, prompt) => {
            if (targetIds.length > 0) {
              apiRef.current?.updateScene({
                appState: {
                  selectedElementIds: Object.fromEntries(targetIds.map((id) => [id, true as const])),
                },
              });
            }
            setAiInitialMode("expand");
            setAiInitialPrompt(prompt ?? "Expand selection with related nodes");
            if (!aiOpen) onToggleAi?.();
          },
        });
      }
      return commandExecutorRef.current;
    }, [aiOpen, onToggleAi]);

    const saveRecoverySnapshot = useCallback(
      (label: string) => {
        const ex = apiRef.current;
        if (!ex) return;
        const sceneData = toSceneData(
          ex.getSceneElements(),
          ex.getAppState(),
        );
        void createLocalSnapshot(drawingId, sceneData, label);
      },
      [drawingId],
    );

    const executeCanvasCommand = useCallback(
      async (command: CanvasCommand) => {
        if (
          command.type === "clear_canvas" ||
          command.type === "delete_group" ||
          command.type === "delete_elements" ||
          command.type === "delete_connectors"
        ) {
          saveRecoverySnapshot(`Before ${command.type}`);
        }
        const res = await getCommandExecutor().execute(command);
        if (res.status === "ambiguous") {
          pendingAmbiguousCommandRef.current = command;
        } else {
          pendingAmbiguousCommandRef.current = null;
        }
        setCommandStatus(res);
      },
      [getCommandExecutor, saveRecoverySnapshot],
    );

    const handleExecutePrompt = useCallback(
      async (prompt: string): Promise<boolean> => {
        const ex = apiRef.current;
        const elements = ex?.getSceneElements() ?? [];
        const sel = ex?.getAppState().selectedElementIds ?? {};
        const hasSel = Object.values(sel).some(Boolean);

        const localCmd = parseDeterministicCommand(prompt, hasSel);
        if (localCmd) {
          await executeCanvasCommand(localCmd);
          return true;
        }

        const byok = useBYOKStore.getState();
        const apiKey = byok.keys[byok.activeProvider] ?? "";
        if (apiKey || byok.activeProvider === "custom") {
          const planned = await planCanvasCommandWithLLM({
            provider: byok.activeProvider,
            apiKey,
            model: byok.models[byok.activeProvider],
            customBaseUrl: byok.customBaseUrl,
            prompt,
            elements,
            selectedIds: sel,
          });
          if (planned.kind === "command") {
            await executeCanvasCommand(planned.command);
            return true;
          }
        }
        return false;
      },
      [executeCanvasCommand],
    );

    // Capture Cmd/Ctrl+K inside the editor for the AI Command Palette.
    useEffect(() => {
      if (readOnly) return;
      const onKey = (e: KeyboardEvent) => {
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "k") {
          e.preventDefault();
          e.stopPropagation();
          setAiPaletteOpen((v) => !v);
        }
      };
      window.addEventListener("keydown", onKey, { capture: true });
      return () => window.removeEventListener("keydown", onKey, { capture: true });
    }, [readOnly]);

    const handleDuplicateSelected = useCallback(() => {
      const ex = apiRef.current;
      if (!ex) return;
      const sel = ex.getAppState().selectedElementIds ?? {};
      const all = ex.getSceneElements();
      const clones = all
        .filter((el) => !el.isDeleted && sel[el.id])
        .map((el) => ({
          ...el,
          id: `${el.id}_dup_${Math.random().toString(36).slice(2, 6)}`,
          x: el.x + 24,
          y: el.y + 24,
          version: 1,
          updated: Date.now(),
        }));
      if (clones.length === 0) return;
      const nextSel = Object.fromEntries(clones.map((c) => [c.id, true as const]));
      ex.updateScene({ elements: [...all, ...clones], appState: { selectedElementIds: nextSel }, captureUpdate: "IMMEDIATELY" });
    }, []);

    const handleToggleLockSelected = useCallback(() => {
      const ex = apiRef.current;
      if (!ex) return;
      const sel = ex.getAppState().selectedElementIds ?? {};
      const all = ex.getSceneElements();
      const selected = all.filter((el) => !el.isDeleted && sel[el.id]);
      const nextLocked = !selected.every((el) => el.locked);
      const updated = all.map((el) =>
        sel[el.id] && !el.isDeleted ? ({ ...el, locked: nextLocked, version: el.version + 1 } as CanvasElement) : el,
      );
      ex.updateScene({ elements: updated, captureUpdate: "IMMEDIATELY" });
    }, []);

    const selectedElements = useMemo(
      () => canvasElements.filter((el) => !el.isDeleted && selectedIds[el.id]),
      [canvasElements, selectedIds],
    );

    const agentBusy = aiCursor.visible || handleBusy.busy;
    const spec = useSpecState(canvasElements, selectedIds, agentBusy);

    /** Doc → canvas: select the linked card and bring it into view. */
    const handleFocusSection = useCallback((id: string) => {
      const ex = apiRef.current;
      if (!ex) return;
      const el = ex.getSceneElements().find((e) => e.id === id && !e.isDeleted);
      if (!el) return;
      ex.updateScene({ appState: { selectedElementIds: { [id]: true } } });
      ex.scrollToContent([el], { fitToContent: false, animate: true });
    }, []);

    const mentions = useMemo(
      () =>
        selectedElements
          .map((el) => spec.sections.get(el.id) ?? (el.containerId ? spec.sections.get(el.containerId) : undefined))
          .filter((sec, i, arr): sec is NonNullable<typeof sec> => Boolean(sec) && arr.indexOf(sec) === i)
          .map((sec) => ({ id: sec.id, label: sec.title })),
      [selectedElements, spec.sections],
    );

    const handleRemoveMention = useCallback((id: string) => {
      const ex = apiRef.current;
      if (!ex) return;
      const sel = { ...(ex.getAppState().selectedElementIds ?? {}) };
      for (const el of ex.getSceneElements()) {
        if (el.id === id || el.containerId === id) delete sel[el.id];
      }
      ex.updateScene({ appState: { selectedElementIds: sel } });
    }, []);

    const cycleGrid = useCallback(() => {
      const order: GridStyle[] = ["dots", "crosshair", "lines", "none"];
      setGridStyle((prev) => order[(order.indexOf(prev) + 1) % order.length]);
    }, []);

    return (
      <CanvasHandleProvider handle={canvasHandle}>
      <div
        className="flex h-full w-full flex-col gap-3 max-lg:h-auto lg:flex-row"
        data-mode={canvasMode}
        data-view={view}
      >
        <p aria-live="polite" className="sr-only">
          {agentBusy ? handleBusy.status || aiCursor.action || "Outpost is drawing" : ""}
        </p>
        <div
          ref={canvasPanelRef}
          role="application"
          aria-label="Board canvas. Press ? for shortcuts."
          aria-hidden={view === "doc" || undefined}
          className={cn(
            "relative min-h-0 min-w-0 overflow-hidden rounded-[var(--radius-panel)] border border-border bg-canvas-bg transition-[flex-grow,flex-basis,opacity,height] duration-200 ease-out",
            "max-lg:h-[68dvh] max-lg:shrink-0 lg:h-full",
            view === "doc" ? "pointer-events-none opacity-0 max-lg:hidden lg:flex-[0_0_0px] lg:border-0" : "opacity-100 lg:flex-[1_1_0px]",
          )}
          inert={view === "doc"}
          onPointerMove={(e) => {
            if (!collabRef.current) return;
            const rect = e.currentTarget.getBoundingClientRect();
            collabRef.current.updateCursor({
              x: Math.round(e.clientX - rect.left),
              y: Math.round(e.clientY - rect.top),
            });
          }}
          onPointerLeave={() => {
            collabRef.current?.updateCursor(null);
          }}
        >
          <SketchCanvas
            onApiReady={(a) => {
              apiRef.current = a;
              const controller = createCanvasHandle(a, {
                getSize: () => ({
                  width: canvasPanelRef.current?.clientWidth ?? 800,
                  height: canvasPanelRef.current?.clientHeight ?? 600,
                }),
                getSafeArea: () => ({ offsets: aiCanvasOffsets, avoidRect: aiPanelRect() }),
                setAgentCursor: (c) =>
                  setAiCursor(c ? { visible: true, x: c.x, y: c.y, action: c.label ?? "" } : { visible: false, x: 0, y: 0, action: "" }),
                setAgentBusy: (busy, status) => setHandleBusy({ busy, status }),
                reducedMotion: () =>
                  typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches),
              });
              handleControllerRef.current = controller;
              setCanvasHandle(controller.handle);
            }}
            initialData={initialData}
            onChange={handleChange}
            theme={theme}
            gridStyle={gridStyle}
            viewModeEnabled={readOnly}
          />

          <CanvasSectionTags elements={canvasElements} spec={spec} viewport={viewport} />

          <LeftToolbar
            activeTool={activeTool}
            onSelectTool={handleSelectTool}
            aiOpen={aiOpen}
            onToggleAi={() => onToggleAi?.()}
            readOnly={readOnly}
          />

          <SelectionBar
            selectedElements={selectedElements}
            readOnly={readOnly}
            onEditProperties={() => {
              document
                .querySelector<HTMLElement>(
                  'aside[aria-label="Properties inspector"] input, aside[aria-label="Properties inspector"] button',
                )
                ?.focus();
            }}
            onDuplicateSelected={handleDuplicateSelected}
            onReorderSelected={handleReorderSelected}
            onToggleLockSelected={handleToggleLockSelected}
            onDeleteSelected={handleDeleteSelected}
            onAiAction={(action, presetPrompt) => {
              setAiInitialMode(action);
              setAiInitialPrompt(presetPrompt);
              if (onAiContextAction) onAiContextAction(action, selectedElements);
              else if (!aiOpen) onToggleAi?.();
            }}
          />

          <AIStudioPanel
            key={`${aiInitialMode ?? "default"}:${aiInitialPrompt ?? ""}`}
            open={aiOpen && !readOnly}
            initialMode={aiInitialMode}
            initialPrompt={aiInitialPrompt}
            selectedElements={selectedElements}
            existingElements={canvasElements}
            onClose={() => onToggleAi?.()}
            onApplyElements={handleApplyAiElements}
            onUpsertElements={handleUpsertAiElements}
            onCommitElements={handleCommitAiElements}
            onExecuteCommandPrompt={handleExecutePrompt}
            onBeforeAiMutate={() => {
              saveRecoverySnapshot("Before AI generation");
              handleBeginAiRun();
            }}
            onFrameElements={handleFrameAiElements}
            onRemoveElementsById={handleRemoveElementsById}
            onCursorUpdate={setAiCursor}
            onAwarenessBroadcast={(c) => collabRef.current?.updateAiPresence(c)}
            onEditGenerated={handleSelectGenerated}
          />

          <AICursorOverlay cursor={aiCursor} viewport={viewport} />

          <AICommandPalette
            open={aiPaletteOpen && !readOnly}
            hasSelection={selectedElements.length > 0}
            onOpenChange={setAiPaletteOpen}
            onRunCommand={(mode, presetPrompt) => {
              setAiInitialMode(mode);
              setAiInitialPrompt(presetPrompt);
              if (!aiOpen) onToggleAi?.();
            }}
            onExecuteDirectCommand={(cmd) => {
              void executeCanvasCommand(cmd);
            }}
          />

          <LiveCursors peers={peers} />

          <CanvasControls
            zoom={zoom}
            elements={canvasElements}
            gridStyle={gridStyle}
            onCycleGrid={cycleGrid}
            onZoomIn={() => handleZoomDelta(0.15)}
            onZoomOut={() => handleZoomDelta(-0.15)}
            onZoomReset={handleZoomReset}
            onFitToContent={handleFitToContent}
          />

          {!readOnly && (
            <AskSketchAIBar
              mentions={mentions}
              onRemoveMention={handleRemoveMention}
              busy={agentBusy}
              hasSelection={selectedElements.length > 0}
              onOpenPalette={() => setAiPaletteOpen(true)}
              onQuickAction={(mode, presetPrompt) => {
                setAiInitialMode(mode);
                setAiInitialPrompt(presetPrompt);
                if (!aiOpen) onToggleAi?.();
              }}
            />
          )}

        <RightInspector
          selectedElements={selectedElements}
          onUpdateSelected={handleUpdateSelected}
          onReorderSelected={handleReorderSelected}
          onAlignSelected={handleAlignSelected}
          onDistributeSelected={handleDistributeSelected}
          activeTool={activeTool}
          toolStrokeWidth={penStrokeWidth}
          toolStrokeColor={penStrokeColor}
          toolOpacity={penOpacity}
          onUpdateToolStyle={(patch) => {
            const ex = apiRef.current;
            const appStatePatch = toAppStatePatch(patch);
            if (appStatePatch.currentItemStrokeWidth !== undefined) {
              setPenStrokeWidth(appStatePatch.currentItemStrokeWidth);
            }
            if (appStatePatch.currentItemStrokeColor !== undefined) {
              setPenStrokeColor(appStatePatch.currentItemStrokeColor);
            }
            if (appStatePatch.currentItemOpacity !== undefined) {
              setPenOpacity(appStatePatch.currentItemOpacity);
            }
            if (Object.keys(appStatePatch).length > 0) {
              ex?.updateScene({ appState: appStatePatch as never });
            }
          }}
          readOnly={readOnly}
        />

        <VisualHistoryDrawer
          open={historyOpen}
          drawingId={drawingId}
          getCurrentScene={() => {
            const s = currentScene();
            return s ? toSceneData(s.elements, s.appState) : null;
          }}
          onRestoreSnapshot={(sceneData) => {
            apiRef.current?.updateScene({
              elements: sceneData.elements as unknown as CanvasElement[],
            });
          }}
          onClose={() => onCloseHistory?.()}
        />
        </div>

        <div
          aria-hidden={view === "canvas" || undefined}
          inert={view === "canvas"}
          className={cn(
            "min-h-0 min-w-0 overflow-hidden rounded-[var(--radius-panel)] border border-border bg-panel transition-[flex-grow,flex-basis,opacity] duration-200 ease-out",
            view === "canvas"
              ? "pointer-events-none opacity-0 max-lg:hidden lg:flex-[0_0_0px] lg:border-0"
              : view === "doc"
                ? "opacity-100 lg:flex-[1_1_0px]"
                : "opacity-100 lg:flex-[0_0_420px] xl:flex-[0_0_440px]",
          )}
        >
          <SpecDocPanel
            title={drawing.title}
            updatedAt={updatedAt}
            saving={saving}
            spec={spec}
            agentBusy={agentBusy}
            onFocusSection={handleFocusSection}
            className={cn("h-full max-lg:max-h-[80dvh]", view === "doc" && "mx-auto max-w-[760px]")}
          />
        </div>
      </div>
      </CanvasHandleProvider>
    );
  },
);
