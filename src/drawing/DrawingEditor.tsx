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
import { ExcalidrawCanvas } from "./ExcalidrawCanvas";

const AUTOSAVE_DEBOUNCE_MS = 800;
const DEFAULT_CANVAS_BACKGROUND = "#fdf8f6";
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
}

export interface DrawingEditorProps {
  drawing: DrawingDTO;
  initialFiles: BinaryFileData[];
  theme: "light" | "dark";
  onStatusChange: (status: SaveStatus, error?: unknown) => void;
  /** Called after a successful save or thumbnail update with fresh metadata. */
  onMetaChange: (patch: Partial<DrawingMetaDTO> & { id: string }) => void;
  /** Called when the canvas goes from empty to non-empty or back. */
  onEmptyChange?: (empty: boolean) => void;
}

export const DrawingEditor = forwardRef<DrawingEditorHandle, DrawingEditorProps>(
  function DrawingEditor({ drawing, initialFiles, theme, onStatusChange, onMetaChange, onEmptyChange }, ref) {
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
            callbacks.current.onMetaChange({ id: drawingId, version: res.version, updatedAt: res.updatedAt });
            return res;
          } catch (err) {
            if (err instanceof ApiError && err.code === "VERSION_CONFLICT") {
              const v = (err.details as { currentVersion?: number } | undefined)?.currentVersion;
              throw new SaveConflictError(v ?? null);
            }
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
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("beforeunload", onBeforeUnload);
      return () => {
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("beforeunload", onBeforeUnload);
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
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [captureSnapshot, currentScene, drawing.title],
    );

    const initialData = useMemo<ExcalidrawInitialDataState>(
      () => ({
        elements: drawing.sceneData.elements as unknown as ExcalidrawElement[],
        // New drawings start on a warm off-white sheet (one of Excalidraw's own
        // background presets); stored drawings keep whatever they saved.
        appState: { viewBackgroundColor: DEFAULT_CANVAS_BACKGROUND, ...(drawing.sceneData.appState as Partial<AppState>) },
        files: Object.fromEntries(initialFiles.map((f) => [f.id, f])),
        scrollToContent: drawing.sceneData.appState.scrollX === undefined,
      }),
      // Initial data is read once per drawing.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [drawingId],
    );

    const handleChange = useCallback(
      (elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
        lastScene.current = { elements, appState, files };
        const empty = !elements.some((el) => !el.isDeleted);
        if (empty !== wasEmpty.current) {
          wasEmpty.current = empty;
          callbacks.current.onEmptyChange?.(empty);
        }
        const fp = sceneFingerprint(elements, appState, files);
        if (lastFingerprint.current === null) {
          // First onChange reflects the loaded scene, not a user edit.
          lastFingerprint.current = fp;
          // Backfill a missing thumbnail (e.g. the tab closed before it rendered).
          if (!hasThumbnail.current && elements.some((el) => !el.isDeleted)) scheduleThumbnail();
          return;
        }
        if (fp === lastFingerprint.current) return;
        lastFingerprint.current = fp;
        getQueue().schedule({ sceneData: toSceneData(elements, appState), files });
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [],
    );

    return (
      <ExcalidrawCanvas
        excalidrawAPI={(a) => {
          apiRef.current = a;
        }}
        initialData={initialData}
        onChange={handleChange}
        theme={theme}
        name={drawing.title}
      />
    );
  },
);
