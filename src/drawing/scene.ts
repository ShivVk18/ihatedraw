/**
 * Conversion between Excalidraw's live editor state and the persisted
 * `SceneData` shape. Binary files are handled separately (see files.ts).
 */
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { SceneData } from "@/lib/contracts";

/** AppState fields worth restoring when a drawing is reopened. */
const PERSISTED_APP_STATE_KEYS = [
  "viewBackgroundColor",
  "gridSize",
  "gridStep",
  "gridModeEnabled",
  "objectsSnapModeEnabled",
  "scrollX",
  "scrollY",
  "zoom",
  "currentItemStrokeColor",
  "currentItemBackgroundColor",
  "currentItemFillStyle",
  "currentItemStrokeWidth",
  "currentItemStrokeStyle",
  "currentItemRoughness",
  "currentItemOpacity",
  "currentItemFontFamily",
  "currentItemFontSize",
  "currentItemTextAlign",
  "currentItemStartArrowhead",
  "currentItemEndArrowhead",
  "currentItemRoundness",
  "currentItemArrowType",
] as const satisfies readonly (keyof AppState)[];

/** Viewport-only fields: persisted, but panning/zooming alone is not an edit. */
const VIEWPORT_KEYS = new Set<string>(["scrollX", "scrollY", "zoom"]);

export function pickPersistedAppState(appState: Partial<AppState>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of PERSISTED_APP_STATE_KEYS) {
    if (appState[key] !== undefined) out[key] = appState[key];
  }
  return out;
}

export function toSceneData(
  elements: readonly ExcalidrawElement[],
  appState: Partial<AppState>,
): SceneData {
  return {
    // Deleted elements are tombstones only needed for live collaboration.
    elements: elements.filter((el) => !el.isDeleted) as unknown as SceneData["elements"],
    appState: pickPersistedAppState(appState),
  };
}

/**
 * Cheap change detector for Excalidraw's very chatty onChange: element
 * versions bump on every edit, so their sum plus count identifies content.
 */
export function sceneFingerprint(
  elements: readonly ExcalidrawElement[],
  appState: Partial<AppState>,
  files: BinaryFiles,
): string {
  let versions = 0;
  for (const el of elements) versions += el.version;
  const state = pickPersistedAppState(appState);
  for (const k of VIEWPORT_KEYS) delete state[k];
  return `${elements.length}:${versions}:${Object.keys(files).length}:${JSON.stringify(state)}`;
}

/** Element `fileId`s actually referenced by the scene (image elements). */
export function referencedFileIds(elements: readonly ExcalidrawElement[]): Set<string> {
  const ids = new Set<string>();
  for (const el of elements) {
    if (el.type === "image" && !el.isDeleted && el.fileId) ids.add(el.fileId);
  }
  return ids;
}
