"use client";

/**
 * Drawing engine: hosts the official Excalidraw editor (via ExcalidrawCanvas)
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
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { ApiError, api } from "@/lib/api-client";
import type { DrawingDTO, DrawingMetaDTO, SceneData } from "@/lib/contracts";
import { SaveConflictError, SaveQueue, type SaveStatus } from "./save-queue";
import { referencedFileIds, sceneFingerprint, toSceneData } from "./scene";
import { uploadNewFiles } from "./files";
import { exportJson, exportPng, exportSvg, renderThumbnail, type SceneSource } from "./io";
import { ExcalidrawCanvas, type GridStyle } from "./ExcalidrawCanvas";
import { LeftToolbar, type CanvasToolType } from "./LeftToolbar";
import { CanvasControls } from "./CanvasControls";
import { SelectionBar, type AiContextAction } from "./SelectionBar";
import { RightInspector, type InspectorTab } from "./RightInspector";
import { AssetsPopover } from "./AssetsPopover";
import { VisualHistoryDrawer } from "./VisualHistoryDrawer";
import { CommentsOverlay } from "@/collab/CommentsOverlay";
import { createLocalSnapshot, markDrawingSynced, queueOfflineSync, saveLocalDrawing } from "@/local/persistence";
import { AIStudioPanel } from "@/ai/AIStudioPanel";
import { AICommandPalette } from "@/ai/AICommandPalette";
import { AskSketchAIBar } from "@/ai/AskSketchAIBar";
import { AICursorOverlay } from "@/ai/AICursorOverlay";
import type { AICursorState } from "@/ai/construction-controller";
import { CanvasCommandExecutor, type CommandExecutionResult } from "@/ai/commands/executor";
import { parseDeterministicCommand } from "@/ai/commands/local-parser";
import { planCanvasCommandWithLLM } from "@/ai/commands/llm-planner";
import type { CanvasCommand } from "@/ai/commands/schema";
import { useBYOKStore } from "@/ai/key-store";
import type { AIGenerationMode } from "@/ai/schema";
import { YjsCollabRoom, type AwarenessPeer } from "@/collab/yjs-room";
import { LiveCursors } from "@/collab/LiveCursors";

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
  getSceneElements(): readonly ExcalidrawElement[];
  getSelectedElements(): readonly ExcalidrawElement[];
  applyElements(newElements: ExcalidrawElement[], mode?: "append" | "replace_selected"): void;
}

export type CanvasMode = "canvas" | "board" | "slides";

export interface DrawingEditorProps {
  drawing: DrawingDTO;
  initialFiles: BinaryFiles | BinaryFileData[];
  theme: "light" | "dark";
  canvasMode?: CanvasMode;
  readOnly?: boolean;
  historyOpen?: boolean;
  onCloseHistory?: () => void;
  commentsOpen?: boolean;
  onCloseComments?: () => void;
  visibility?: "PRIVATE" | "SHARED";
  shareToken?: string | null;
  aiOpen?: boolean;
  onToggleAi?: () => void;
  onAiContextAction?: (action: AiContextAction, selected: readonly ExcalidrawElement[]) => void;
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
      readOnly = false,
      historyOpen = false,
      onCloseHistory,
      commentsOpen = false,
      onCloseComments,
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
    const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
    const lastFingerprint = useRef<string | null>(null);
    const uploadedFiles = useRef(new Set(drawing.fileIds));
    const thumbTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const hasThumbnail = useRef(drawing.thumbnailUrl !== null);
    /**
     * Latest scene seen via onChange. Needed at unmount: Excalidraw (a class
     * component) clears its scene before our effect cleanups run.
     */
    const lastScene = useRef<SceneSource | null>(null);
    const callbacks = useRef({ onStatusChange, onMetaChange, onEmptyChange });
    callbacks.current = { onStatusChange, onMetaChange, onEmptyChange };
    const wasEmpty = useRef<boolean | null>(null);

    const [activeTool, setActiveTool] = useState<string>("selection");
    const [zoom, setZoom] = useState<number>(1);
    const [viewport, setViewport] = useState<{ scrollX: number; scrollY: number; zoom: number }>({
      scrollX: 0,
      scrollY: 0,
      zoom: 1,
    });
    const [aiCursor, setAiCursor] = useState<AICursorState>({ visible: false, x: 0, y: 0, action: "" });
    const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
    const [layersOpen, setLayersOpen] = useState(false);
    const [assetsOpen, setAssetsOpen] = useState(false);
    const [gridStyle, setGridStyle] = useState<GridStyle>("dots");
    const [inspectorTab, setInspectorTab] = useState<InspectorTab>("properties");
    const [aiInitialMode, setAiInitialMode] = useState<AIGenerationMode | undefined>(undefined);
    const [aiInitialPrompt, setAiInitialPrompt] = useState<string | undefined>(undefined);
    const [aiPaletteOpen, setAiPaletteOpen] = useState(false);
    const [commandStatus, setCommandStatus] = useState<CommandExecutionResult | null>(null);
    const lastAiElementIdsRef = useRef<string[]>([]);
    const pendingAmbiguousCommandRef = useRef<CanvasCommand | null>(null);
    const [peers, setPeers] = useState<AwarenessPeer[]>([]);
    const collabRef = useRef<YjsCollabRoom | null>(null);
    const [canvasElements, setCanvasElements] = useState<readonly ExcalidrawElement[]>(
      () => drawing.sceneData.elements as unknown as ExcalidrawElement[],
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
          const used = referencedFileIds(snap.sceneData.elements as unknown as ExcalidrawElement[]);
          await uploadNewFiles(drawingId, snap.files, uploadedFiles.current, used);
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
      const room = new YjsCollabRoom({
        drawingId,
        wsUrl,
        token: shareToken,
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

    const initialData = useMemo<ExcalidrawInitialDataState>(
      () => ({
        elements: drawing.sceneData.elements as unknown as ExcalidrawElement[],
        // Default to neutral graphite stroke on warm drafting paper.
        appState: {
          viewBackgroundColor: DEFAULT_CANVAS_BACKGROUND,
          currentItemStrokeColor: "#262421",
          currentItemRoughness: 0,
          currentItemFontFamily: 2,
          ...(drawing.sceneData.appState as Partial<AppState>),
        },
        files: Array.isArray(initialFiles)
          ? Object.fromEntries(initialFiles.map((f) => [f.id, f]))
          : initialFiles,
        scrollToContent: drawing.sceneData.appState.scrollX === undefined,
      }),
      // Initial data is read once per drawing.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [drawingId],
    );

    const handleChange = useCallback(
      (elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
        lastScene.current = { elements, appState, files };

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
        if (lastFingerprint.current === null) {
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
        ex.updateScene({ appState: { currentItemStrokeWidth: 4, currentItemOpacity: 60 } });
        ex.setActiveTool({ type: "freedraw" });
        setActiveTool("marker");
        return;
      }
      if (tool === "connector") {
        ex.updateScene({ appState: { currentItemArrowType: "elbow" as never } });
        ex.setActiveTool({ type: "arrow" });
        setActiveTool("connector");
        return;
      }
      if (tool === "freedraw") {
        ex.updateScene({ appState: { currentItemStrokeWidth: 2, currentItemOpacity: 100 } });
      }
      ex.setActiveTool({ type: tool as never });
    }, []);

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
      ex.updateScene({ elements: updated, appState: { selectedElementIds: {} } });
    }, []);

    const handleSelectLayerElement = useCallback((id: string) => {
      const ex = apiRef.current;
      if (!ex) return;
      const target = ex.getSceneElements().find((el) => el.id === id && !el.isDeleted);
      ex.updateScene({ appState: { selectedElementIds: { [id]: true } } });
      if (target) ex.scrollToContent([target], { fitToContent: false, animate: true });
    }, []);

    const handleUpdateSelected = useCallback((patch: Record<string, unknown>) => {
      const ex = apiRef.current;
      if (!ex) return;
      const sel = ex.getAppState().selectedElementIds ?? {};
      const updated = ex.getSceneElements().map((el) =>
        sel[el.id] && !el.isDeleted
          ? ({ ...el, ...patch, version: el.version + 1, updated: Date.now() } as ExcalidrawElement)
          : el,
      );
      ex.updateScene({ elements: updated });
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
      ex.updateScene({ elements });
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
          return { ...el, x, y, version: el.version + 1, updated: Date.now() } as ExcalidrawElement;
        });
        ex.updateScene({ elements: updated });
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
        } as ExcalidrawElement;
      });
      ex.updateScene({ elements: updated });
    }, []);

    const handleRemoveElementsById = useCallback((ids: string[]) => {
      const ex = apiRef.current;
      if (!ex) return;
      const idSet = new Set(ids);
      const updated = ex.getSceneElements().map((el) => (idSet.has(el.id) ? { ...el, isDeleted: true } : el));
      ex.updateScene({ elements: updated, appState: { selectedElementIds: {} } });
    }, []);

    const handleUpsertAiElements = useCallback((batch: ExcalidrawElement[]) => {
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
      if (added.length > 0) {
        ex.scrollToContent(added, { fitToContent: false, animate: true });
      }
    }, []);

    const handleCommitAiElements = useCallback((batch: ExcalidrawElement[]) => {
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
      ex.updateScene({
        elements: [...addedGroups, ...updated, ...addedForeground],
        captureUpdate: "IMMEDIATELY",
      });
      ex.scrollToContent(batch, {
        fitToViewport: true,
        viewportZoomFactor: 0.88,
        minZoom: 0.45,
        maxZoom: 1.4,
        animate: true,
        canvasOffsets: { left: aiOpen ? 404 : 60, right: 268, top: 56, bottom: 72 },
      });
    }, [aiOpen]);

    const handleSelectGenerated = useCallback((ids: string[]) => {
      const ex = apiRef.current;
      if (!ex || ids.length === 0) return;
      const nextSelected = Object.fromEntries(ids.map((id) => [id, true as const]));
      ex.updateScene({ appState: { selectedElementIds: nextSelected } });
      setInspectorTab("properties");
    }, []);

    const handleApplyAiElements = useCallback(
      (newElements: ExcalidrawElement[], mode: "append" | "replace_selected" = "append") => {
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
          undo: () => collabRef.current?.undo() ?? false,
          redo: () => collabRef.current?.redo() ?? false,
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

    const handleSelectCandidate = useCallback(
      async (candidateId: string) => {
        const pending = pendingAmbiguousCommandRef.current;
        if (!pending) return;
        const nextCmd = {
          ...pending,
          ...("target" in pending ? { target: { kind: "by_ids" as const, ids: [candidateId] } } : {}),
        } as CanvasCommand;
        await executeCanvasCommand(nextCmd);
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
      ex.updateScene({ elements: [...all, ...clones], appState: { selectedElementIds: nextSel } });
    }, []);

    const handleToggleLockSelected = useCallback(() => {
      const ex = apiRef.current;
      if (!ex) return;
      const sel = ex.getAppState().selectedElementIds ?? {};
      const all = ex.getSceneElements();
      const selected = all.filter((el) => !el.isDeleted && sel[el.id]);
      const nextLocked = !selected.every((el) => el.locked);
      const updated = all.map((el) =>
        sel[el.id] && !el.isDeleted ? ({ ...el, locked: nextLocked, version: el.version + 1 } as ExcalidrawElement) : el,
      );
      ex.updateScene({ elements: updated });
    }, []);

    const selectedElements = useMemo(
      () => canvasElements.filter((el) => !el.isDeleted && selectedIds[el.id]),
      [canvasElements, selectedIds],
    );

    const cycleGrid = useCallback(() => {
      const order: GridStyle[] = ["dots", "crosshair", "lines", "none"];
      setGridStyle((prev) => order[(order.indexOf(prev) + 1) % order.length]);
    }, []);

    return (
      <div className="relative flex h-full w-full overflow-hidden bg-background" data-mode={canvasMode}>
        <div
          className="relative min-w-0 flex-1 h-full"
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
          <ExcalidrawCanvas
            excalidrawAPI={(a) => {
              apiRef.current = a;
            }}
            initialData={initialData}
            onChange={handleChange}
            theme={theme}
            gridStyle={gridStyle}
            name={drawing.title}
            viewModeEnabled={readOnly}
          />

          <LeftToolbar
            activeTool={activeTool}
            onSelectTool={handleSelectTool}
            aiOpen={aiOpen}
            onToggleAi={() => onToggleAi?.()}
            layersOpen={layersOpen}
            onToggleLayers={() => {
              setLayersOpen((v) => !v);
              setInspectorTab("layers");
            }}
            assetsOpen={assetsOpen}
            onToggleAssets={() => setAssetsOpen((v) => !v)}
            readOnly={readOnly}
          />

          <AssetsPopover
            open={assetsOpen && !readOnly}
            onInsertElements={(els) => {
              handleApplyAiElements(els, "append");
              setAssetsOpen(false);
            }}
            onClose={() => setAssetsOpen(false)}
          />

          <SelectionBar
            selectedElements={selectedElements}
            readOnly={readOnly}
            onEditProperties={() => setInspectorTab("properties")}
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
            onBeforeAiMutate={() => saveRecoverySnapshot("Before AI generation")}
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
              hasSelection={selectedElements.length > 0}
              onOpenPalette={() => setAiPaletteOpen(true)}
              onExecutePrompt={handleExecutePrompt}
              commandStatus={commandStatus}
              onConfirmCommand={(cmd) => {
                void executeCanvasCommand(cmd);
              }}
              onSelectCandidate={(candidateId) => {
                void handleSelectCandidate(candidateId);
              }}
              onUndoCommand={() => {
                void executeCanvasCommand({ type: "undo" });
              }}
              onDismissStatus={() => setCommandStatus(null)}
              onQuickAction={(mode, presetPrompt) => {
                setAiInitialMode(mode);
                setAiInitialPrompt(presetPrompt);
                if (!aiOpen) onToggleAi?.();
              }}
            />
          )}
        </div>

        <RightInspector
          selectedElements={selectedElements}
          allElements={canvasElements}
          layersOpen={layersOpen}
          activeTab={inspectorTab}
          onTabChange={setInspectorTab}
          onCloseLayers={() => setLayersOpen(false)}
          onUpdateSelected={handleUpdateSelected}
          onReorderSelected={handleReorderSelected}
          onAlignSelected={handleAlignSelected}
          onDistributeSelected={handleDistributeSelected}
          onSelectElement={handleSelectLayerElement}
          onApplyAiElements={handleApplyAiElements}
          onExecuteCommandPrompt={handleExecutePrompt}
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
              elements: sceneData.elements as unknown as ExcalidrawElement[],
            });
          }}
          onClose={() => onCloseHistory?.()}
        />

        <CommentsOverlay
          open={commentsOpen}
          drawingId={drawingId}
          anchorPos={selectedElements[0] ? { x: selectedElements[0].x, y: selectedElements[0].y } : null}
          onClose={() => onCloseComments?.()}
        />
      </div>
    );
  },
);
