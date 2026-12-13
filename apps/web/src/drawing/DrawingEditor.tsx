"use client";

/**
 * Drawing engine: hosts the SketchDoc vector canvas (SketchCanvas)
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
} from "@sketchdoc/core/canvas-types";
import { ApiError, api } from "@/lib/api-client";
import type { DrawingDTO, DrawingMetaDTO, SceneData } from "@sketchdoc/core/contracts";
import { SaveConflictError, SaveQueue, type SaveStatus } from "./save-queue";
import { TrailingWriter } from "./trailing-writer";
import { referencedFileIds, sceneFingerprint, toSceneData } from "./scene";
import { uploadNewFiles } from "./files";
import { exportJson, exportPng, exportSvg, renderThumbnail, type SceneSource } from "./io";
import { SketchCanvas, type GridStyle } from "./SketchCanvas";
import { toAppStatePatch } from "./pen-properties";
import { LeftToolbar, type CanvasToolType } from "./LeftToolbar";
import { CanvasControls } from "./CanvasControls";
import { SelectionBar } from "./SelectionBar";
import { RightInspector } from "./RightInspector";
import { VisualHistoryDrawer } from "./VisualHistoryDrawer";
import { createLocalSnapshot, markDrawingSynced, queueOfflineSync, saveLocalDrawing } from "@/local/persistence";
import { AICommandPalette } from "@/ai/AICommandPalette";
import { AICursorOverlay } from "@/ai/AICursorOverlay";
import { AIBar } from "@/features/composer/AIBar";
import { PipLayer } from "@/features/composer/PipLayer";
import { usePipMode } from "@/features/composer/pip-mode";
import { useComposer } from "@/features/composer/store";
import { useGenerationRunner } from "@/features/composer/use-generation-runner";
import type { AICursorState } from "@sketchdoc/ai/construction-controller";
import { CanvasCommandExecutor, type CommandExecutionResult } from "@sketchdoc/ai/commands/executor";
import type { CanvasCommand } from "@sketchdoc/ai/commands/schema";
import { YjsCollabRoom, type AwarenessPeer } from "@sketchdoc/canvas-kit/collab/yjs-room";
import { LiveCursors } from "@sketchdoc/canvas-kit/collab/LiveCursors";
import { docOwner, withDoc, type ElementDocPatch } from "./element-doc";
import { CanvasSectionTags, SpecDocPanel, useSpecState } from "./SpecDocPanel";
import { cn } from "@sketchdoc/ui/lib/utils";
import { canvasColors } from "@sketchdoc/ui/tokens";
import { createCanvasHandle, type CanvasHandleController } from "@sketchdoc/canvas-kit/handle-adapter";
import type { CanvasHandle } from "@sketchdoc/canvas-kit/handle";
import { CanvasHandleProvider } from "@sketchdoc/canvas-kit/handle-provider";
import { realtimeAuth } from "@/lib/platform/realtime";
import { useProfile } from "@/features/profile/store";

const AUTOSAVE_DEBOUNCE_MS = 800;
const LOCAL_SAVE_WAIT_MS = 300;
const LOCAL_SAVE_MAX_WAIT_MS = 2000;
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
  /** Asks the shell to show the doc panel next to the canvas. */
  onShowDoc?: () => void;
  /** Last saved time, shown in the spec doc meta line. */
  updatedAt?: string;
  saving?: boolean;
  /** Prefills the AI bar once on mount (e.g. a prompt sent from Home). */
  initialAiPrompt?: string;
  readOnly?: boolean;
  historyOpen?: boolean;
  onCloseHistory?: () => void;
  commentsOpen?: boolean;
  onCloseComments?: () => void;
  visibility?: "PRIVATE" | "SHARED";
  onPeersChange?: (peers: AwarenessPeer[]) => void;
  onStatusChange: (status: SaveStatus, error?: unknown) => void;
  /** Called after a successful save or thumbnail update with fresh metadata. */
  onMetaChange: (patch: Partial<DrawingMetaDTO> & { id: string }) => void;
  /** Called when the canvas goes from empty to non-empty or back. */
  onEmptyChange?: (empty: boolean) => void;
}

const HIDDEN_CURSOR: AICursorState = { visible: false, x: 0, y: 0, action: "" };

export const DrawingEditor = forwardRef<DrawingEditorHandle, DrawingEditorProps>(
  function DrawingEditor(
    {
      drawing,
      initialFiles,
      theme,
      canvasMode = "canvas",
      view = "split",
      onShowDoc,
      updatedAt,
      saving = false,
      initialAiPrompt,
      readOnly = false,
      historyOpen = false,
      onCloseHistory,
      visibility = "PRIVATE",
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

    // The offline copy in IndexedDB. Each write stores the whole scene, so a
    // drag writes it when it pauses instead of on every move.
    const [localWriter] = useState(
      () =>
        new TrailingWriter<SceneData>({
          waitMs: LOCAL_SAVE_WAIT_MS,
          maxWaitMs: LOCAL_SAVE_MAX_WAIT_MS,
          write: (sceneData) =>
            void saveLocalDrawing({
              id: drawingId,
              title: drawing.title,
              folderId: drawing.folderId,
              visibility,
              sceneData,
              version: versionRef.current,
              dirty: true,
            }),
        }),
    );

    const createQueue = () =>
      new SaveQueue<Snapshot>({
        initialVersion: versionRef.current,
        debounceMs: AUTOSAVE_DEBOUNCE_MS,
        onStatusChange: (s, e) => callbacks.current.onStatusChange(s, e),
        save: async (snap, baseVersion, force) => {
          // Before the request, so it can't land after markDrawingSynced and
          // flag a saved scene as unsaved.
          localWriter.flush();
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
      const auth = realtimeAuth(drawingId);
      const room = new YjsCollabRoom({
        drawingId,
        wsUrl,
        token: auth.token,
        documentName: auth.documentName,
        userName: useProfile.getState().profile.displayName?.trim() || "Collaborator",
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
    }, [drawingId, visibility, onPeersChange]);

    // Own the queue's lifecycle: flush on tab hide / unmount, warn before
    // closing with unsaved changes. Each mount gets a fresh, live queue.
    useEffect(() => {
      const queue = getQueue();
      const onVisibility = () => {
        if (document.visibilityState !== "hidden") return;
        localWriter.flush();
        void queue.flush().then(flushThumbnail);
      };
      const onBeforeUnload = (e: BeforeUnloadEvent) => {
        localWriter.flush();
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
        localWriter.flush();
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
        localWriter.schedule(sceneData);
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
      if (tool === "connector" || tool === "double-connector") {
        ex.updateScene({ appState: { currentItemArrowType: "elbow" } });
        ex.setActiveTool({ type: tool });
        setActiveTool(tool);
        return;
      }
      if (tool === "curved-connector") {
        ex.updateScene({ appState: { currentItemArrowType: "round" } });
        ex.setActiveTool({ type: "curved-connector" });
        setActiveTool("curved-connector");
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
      });
    }, [aiCanvasOffsets]);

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
            useComposer.getState().prefill(prompt ?? "Expand selection with related nodes", "expand");
          },
        });
      }
      return commandExecutorRef.current;
    }, []);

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

    // Cmd/Ctrl+K focuses the AI bar.
    useEffect(() => {
      if (readOnly) return;
      const onKey = (e: KeyboardEvent) => {
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "k") {
          e.preventDefault();
          e.stopPropagation();
          useComposer.getState().requestFocus();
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

    const composerBusy = useComposer((s) => s.busy);
    const pipMode = usePipMode();
    const pipActive = useComposer((s) => s.phase !== "idle");
    const pipOnStage = pipActive && pipMode === "full";
    const agentBusy = aiCursor.visible || handleBusy.busy || composerBusy;

    useGenerationRunner({
      handle: canvasHandle,
      selectedElements,
      existingElements: canvasElements,
      onUpsertElements: handleUpsertAiElements,
      onCommitElements: handleCommitAiElements,
      onBeforeAiMutate: () => {
        saveRecoverySnapshot("Before AI generation");
        handleBeginAiRun();
      },
      onRemoveElementsById: handleRemoveElementsById,
      onCursorUpdate: setAiCursor,
      onAwarenessBroadcast: (c) => collabRef.current?.updateAiPresence(c),
    });

    // A prompt sent from Home lands in the bar once, prefilled and focused.
    useEffect(() => {
      if (initialAiPrompt) useComposer.getState().prefill(initialAiPrompt, "diagram");
    }, [initialAiPrompt]);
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

    /** The one selected element's page; the outline stays up while the agent writes. */
    const pageElement = useMemo(
      () => (!agentBusy && selectedElements.length === 1 ? docOwner(selectedElements[0]!, canvasElements) : null),
      [agentBusy, selectedElements, canvasElements],
    );

    const handlePatchDoc = useCallback((id: string, patch: (current: CanvasElement) => ElementDocPatch) => {
      const ex = apiRef.current;
      const current = ex?.getSceneElements().find((e) => e.id === id);
      if (!ex || !current) return;
      const next = withDoc(current, patch(current));
      ex.updateScene({
        elements: ex.getSceneElementsIncludingDeleted().map((el) => (el.id === id ? next : el)),
        captureUpdate: "IMMEDIATELY",
      });
    }, []);

    const handleCloseDoc = useCallback(() => {
      apiRef.current?.updateScene({ appState: { selectedElementIds: {} } });
    }, []);

    const docPage = useMemo(
      () => (pageElement ? { element: pageElement, elements: canvasElements, readOnly, onBack: handleCloseDoc, onPatch: handlePatchDoc } : null),
      [pageElement, canvasElements, readOnly, handleCloseDoc, handlePatchDoc],
    );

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
          {agentBusy ? handleBusy.status || aiCursor.action || "SketchDoc is drawing" : ""}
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
            const z = viewport.zoom || 1;
            collabRef.current.updateCursor({
              x: Math.round((e.clientX - rect.left) / z - viewport.scrollX),
              y: Math.round((e.clientY - rect.top) / z - viewport.scrollY),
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
                getSafeArea: () => ({ offsets: aiCanvasOffsets, avoidRect: null }),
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
            onFocusAi={() => useComposer.getState().requestFocus()}
            readOnly={readOnly}
          />

          <SelectionBar
            selectedElements={selectedElements}
            readOnly={readOnly}
            onOpenDoc={view === "canvas" && pageElement ? onShowDoc : undefined}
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
              useComposer.getState().prefill(presetPrompt, action);
            }}
          />

          {/* Pip replaces the agent pointer while it draws. */}
          <AICursorOverlay cursor={pipOnStage ? HIDDEN_CURSOR : aiCursor} viewport={viewport} />

          <AICommandPalette
            open={aiPaletteOpen && !readOnly}
            hasSelection={selectedElements.length > 0}
            onOpenChange={setAiPaletteOpen}
            onRunCommand={(mode, presetPrompt) => {
              useComposer.getState().prefill(presetPrompt, mode);
            }}
            onExecuteDirectCommand={(cmd) => {
              void executeCanvasCommand(cmd);
            }}
          />

          <LiveCursors peers={peers} viewport={viewport} />

          {!readOnly && <PipLayer />}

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
            <AIBar
              mentions={mentions}
              onRemoveMention={handleRemoveMention}
              onOpenPalette={() => setAiPaletteOpen(true)}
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
            page={docPage}
            className={cn("h-full max-lg:max-h-[80dvh]", view === "doc" && "mx-auto max-w-[760px]")}
          />
        </div>
      </div>
      </CanvasHandleProvider>
    );
  },
);
