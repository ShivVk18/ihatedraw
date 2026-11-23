/**
 * Import / export and thumbnail rendering. Uses Excalidraw's own utilities so
 * output is identical to the native editor. The package is imported lazily
 * because it touches `window` at module load.
 */
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, NonDeleted } from "@excalidraw/excalidraw/element/types";
import type { SceneData } from "@/lib/contracts";
import { toSceneData } from "./scene";

const loadExcalidraw = () => import("@excalidraw/excalidraw");

export interface SceneSource {
  elements: readonly ExcalidrawElement[];
  appState: Partial<AppState>;
  files: BinaryFiles;
}

const nonDeleted = (els: readonly ExcalidrawElement[]) =>
  els.filter((e) => !e.isDeleted) as NonDeleted<ExcalidrawElement>[];

export function safeFileName(title: string): string {
  return title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").trim().slice(0, 100) || "drawing";
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportPng(scene: SceneSource, title: string): Promise<void> {
  const { exportToBlob } = await loadExcalidraw();
  const blob = await exportToBlob({
    elements: nonDeleted(scene.elements),
    appState: { ...scene.appState, exportBackground: true },
    files: scene.files,
    mimeType: "image/png",
    exportPadding: 16,
  });
  downloadBlob(blob, `${safeFileName(title)}.png`);
}

export async function exportSvg(scene: SceneSource, title: string): Promise<void> {
  const { exportToSvg } = await loadExcalidraw();
  const svg = await exportToSvg({
    elements: nonDeleted(scene.elements),
    appState: { ...scene.appState, exportBackground: true },
    files: scene.files,
    exportPadding: 16,
  });
  const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
  downloadBlob(blob, `${safeFileName(title)}.svg`);
}

export async function exportJson(scene: SceneSource, title: string): Promise<void> {
  const { serializeAsJSON } = await loadExcalidraw();
  // "local" keeps embedded files so the export is fully self-contained.
  const json = serializeAsJSON(nonDeleted(scene.elements), scene.appState, scene.files, "local");
  downloadBlob(new Blob([json], { type: "application/json" }), `${safeFileName(title)}.excalidraw`);
}

export interface ParsedImport {
  title: string;
  sceneData: SceneData;
  files: BinaryFiles;
}

/**
 * Parses an `.excalidraw` / `.json` file (or a PNG/SVG with an embedded
 * scene) using Excalidraw's own loader, which also migrates old formats.
 */
export async function parseExcalidrawFile(file: File): Promise<ParsedImport> {
  const { loadFromBlob } = await loadExcalidraw();
  let restored: Awaited<ReturnType<typeof loadFromBlob>>;
  try {
    restored = await loadFromBlob(file, null, null);
  } catch {
    throw new Error(`"${file.name}" is not a valid Excalidraw file`);
  }
  const title = file.name.replace(/\.(excalidraw|json|png|svg)$/i, "").trim() || "Imported drawing";
  return {
    title: title.slice(0, 120),
    sceneData: toSceneData(restored.elements, restored.appState),
    files: restored.files,
  };
}

/** Renders a small PNG preview for workspace cards. Returns null for empty scenes. */
export async function renderThumbnail(scene: SceneSource): Promise<Blob | null> {
  const elements = nonDeleted(scene.elements);
  if (elements.length === 0) return null;
  const { exportToBlob } = await loadExcalidraw();
  return exportToBlob({
    elements,
    appState: {
      viewBackgroundColor: scene.appState.viewBackgroundColor ?? "#ffffff",
      exportBackground: true,
      exportWithDarkMode: false,
    },
    files: scene.files,
    mimeType: "image/png",
    maxWidthOrHeight: 480,
    exportPadding: 24,
  });
}
