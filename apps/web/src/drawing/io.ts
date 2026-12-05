/**
 * Import / export and thumbnail rendering using the native vector renderer.
 */
import type { AppState, BinaryFiles, CanvasElement, NonDeleted } from "@sketchdoc/core/canvas-types";
import type { SceneData } from "@sketchdoc/core/contracts";
import { toSceneData } from "./scene";
import { renderSceneToPngBlob, renderSceneToSvgString } from "./vector-renderer";
import { canvasColors } from "@sketchdoc/ui/tokens";

export interface SceneSource {
  elements: readonly CanvasElement[];
  appState: Partial<AppState>;
  files: BinaryFiles;
}

const nonDeleted = (els: readonly CanvasElement[]) =>
  els.filter((e) => !e.isDeleted) as NonDeleted<CanvasElement>[];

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
  const blob = await renderSceneToPngBlob(
    nonDeleted(scene.elements),
    { ...scene.appState, exportBackground: true },
    scene.files,
    { padding: 16, background: true },
  );
  downloadBlob(blob, `${safeFileName(title)}.png`);
}

export async function exportSvg(scene: SceneSource, title: string): Promise<void> {
  const svgString = renderSceneToSvgString(
    nonDeleted(scene.elements),
    { ...scene.appState, exportBackground: true },
    scene.files,
    { padding: 16, background: true },
  );
  const blob = new Blob([svgString], { type: "image/svg+xml" });
  downloadBlob(blob, `${safeFileName(title)}.svg`);
}

export async function exportJson(scene: SceneSource, title: string): Promise<void> {
  const payload = {
    type: "sketchai",
    version: 2,
    elements: nonDeleted(scene.elements),
    appState: {
      viewBackgroundColor: scene.appState.viewBackgroundColor ?? canvasColors.exportBackground,
      gridSize: scene.appState.gridSize ?? 20,
    },
    files: scene.files,
  };
  const json = JSON.stringify(payload, null, 2);
  downloadBlob(new Blob([json], { type: "application/json" }), `${safeFileName(title)}.json`);
}

export interface ParsedImport {
  title: string;
  sceneData: SceneData;
  files: BinaryFiles;
}

/**
 * Parses a `.json` scene file into SceneData. Files exported by Excalidraw
 * (`.excalidraw`) use the same element shape and are accepted too.
 */
export async function parseDrawingFile(file: File): Promise<ParsedImport> {
  let parsed: {
    elements?: CanvasElement[];
    appState?: Partial<AppState>;
    files?: BinaryFiles;
  };
  try {
    const text = await file.text();
    parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.elements)) {
      throw new Error("Missing elements array");
    }
  } catch {
    throw new Error(`"${file.name}" is not a valid drawing file`);
  }
  const title = file.name.replace(/\.(excalidraw|json|png|svg)$/i, "").trim() || "Imported drawing";
  return {
    title: title.slice(0, 120),
    sceneData: toSceneData(parsed.elements ?? [], parsed.appState ?? {}),
    files: parsed.files ?? {},
  };
}

/** Renders a small PNG preview for workspace cards. Returns null for empty scenes. */
export async function renderThumbnail(scene: SceneSource): Promise<Blob | null> {
  const elements = nonDeleted(scene.elements);
  if (elements.length === 0) return null;
  return renderSceneToPngBlob(
    elements,
    {
      viewBackgroundColor: scene.appState.viewBackgroundColor ?? canvasColors.exportBackground,
      exportBackground: true,
      exportWithDarkMode: false,
    },
    scene.files,
    { padding: 24, maxWidthOrHeight: 480, background: true },
  );
}
