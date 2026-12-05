/**
 * Native SketchAI vector canvas element & scene types.
 * Compatible with existing persisted SceneData JSON while supporting expanded
 * native drawing tools (Triangle, Hexagon, Star, Sticky Note, Frame, Laser, etc.).
 */

export type FileId = string;
export type DataURL = string;

export type StrokeStyle = "solid" | "dashed" | "dotted";
export type FillStyle = "solid" | "hachure" | "cross-hatch" | "zigzag" | "glass";
export type Arrowhead = "arrow" | "bar" | "dot" | "triangle" | null;
export type TextAlign = "left" | "center" | "right";
export type VerticalAlign = "top" | "middle" | "bottom";
export type CaptureUpdateActionType = "IMMEDIATELY" | "EVENTUALLY" | "NEVER";

export type CanvasElementType =
  | "rectangle"
  | "squircle"
  | "pill"
  | "ellipse"
  | "diamond"
  | "triangle"
  | "hexagon"
  | "star"
  | "sticky"
  | "frame"
  | "line"
  | "arrow"
  | "freedraw"
  | "text"
  | "image"
  | "selection";

export interface BoundElementRef {
  id: string;
  type: "arrow" | "text";
}

export interface PointBinding {
  elementId: string;
  focus?: number;
  gap?: number;
  fixedPoint?: readonly [number, number] | null;
}

export interface CanvasElement {
  id: string;
  type: CanvasElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  strokeColor: string;
  backgroundColor: string;
  fillStyle: FillStyle;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  roundness: null | { type: number; value?: number };
  roughness: number;
  opacity: number;
  seed: number;
  version: number;
  versionNonce: number;
  index?: string | null;
  isDeleted: boolean;
  groupIds: readonly string[];
  frameId: string | null;
  boundElements: readonly BoundElementRef[] | null;
  updated: number;
  link?: string | null;
  locked: boolean;
  customData?: Record<string, unknown>;

  // Linear / Arrow / Connector properties
  points?: readonly (readonly [number, number])[];
  lastCommittedPoint?: readonly [number, number] | null;
  startBinding?: PointBinding | null;
  endBinding?: PointBinding | null;
  startArrowhead?: Arrowhead;
  endArrowhead?: Arrowhead;
  elbowed?: boolean;

  // Freedraw properties
  pressures?: readonly number[];
  simulatePressure?: boolean;

  // Text properties
  text?: string;
  originalText?: string;
  fontSize?: number;
  fontFamily?: number;
  textAlign?: TextAlign;
  verticalAlign?: VerticalAlign;
  containerId?: string | null;
  lineHeight?: number;
  autoResize?: boolean;

  // Image properties
  fileId?: FileId | null;
  status?: "pending" | "saved" | "error";
  scale?: readonly [number, number];

  // Frame properties
  name?: string | null;
}

/**
 * `customData` keys every agent-made element carries (ADR-017). The UI uses
 * them (not the `ai_` id prefix) for the fade-in and the "made by AI" hatch.
 */
export interface AgentElementMeta {
  createdBy?: "agent" | "user";
  /** Id of the agent run that made the element; one run = one undo step. */
  agentRunId?: string;
}

export function isAgentElement(el: Pick<CanvasElement, "customData">): boolean {
  return el.customData?.createdBy === "agent";
}

export function agentRunIdOf(el: Pick<CanvasElement, "customData">): string | null {
  const v = el.customData?.agentRunId;
  return typeof v === "string" ? v : null;
}

export type NonDeleted<T extends CanvasElement> = T & { isDeleted: false };

export interface BinaryFileData {
  id: FileId;
  mimeType: string;
  dataURL: DataURL;
  created: number;
  lastRetrieved?: number;
}

export type BinaryFiles = Record<string, BinaryFileData>;

export interface AppState {
  theme: "light" | "dark";
  viewBackgroundColor: string;
  gridSize: number;
  gridStep: number;
  gridModeEnabled: boolean;
  objectsSnapModeEnabled: boolean;
  scrollX: number;
  scrollY: number;
  zoom: { value: number };
  selectedElementIds: Record<string, boolean>;
  activeTool?: { type: string };
  currentItemStrokeColor: string;
  currentItemBackgroundColor: string;
  currentItemFillStyle: FillStyle;
  currentItemStrokeWidth: number;
  currentItemStrokeStyle: StrokeStyle;
  currentItemRoughness: number;
  currentItemOpacity: number;
  currentItemFontFamily: number;
  currentItemFontSize: number;
  currentItemTextAlign: TextAlign;
  currentItemStartArrowhead: Arrowhead;
  currentItemEndArrowhead: Arrowhead;
  currentItemRoundness: "round" | "sharp";
  currentItemArrowType: "sharp" | "round" | "elbow";
  exportBackground?: boolean;
  exportWithDarkMode?: boolean;
}

export interface SketchCanvasAPI {
  getSceneElements: () => readonly CanvasElement[];
  getSceneElementsIncludingDeleted: () => readonly CanvasElement[];
  getAppState: () => AppState;
  getFiles: () => BinaryFiles;
  addFiles: (files: BinaryFileData[]) => void;
  updateScene: (scene: {
    elements?: readonly CanvasElement[] | null;
    appState?: Partial<AppState> | null;
    captureUpdate?: CaptureUpdateActionType;
  }) => void;
  setActiveTool: (tool: { type: string }) => void;
  scrollToContent: (
    target?: readonly CanvasElement[],
    opts?: {
      fitToContent?: boolean;
      fitToViewport?: boolean;
      viewportZoomFactor?: number;
      minZoom?: number;
      maxZoom?: number;
      animate?: boolean;
      /** Animation length in ms when `animate` is set (default 300). */
      duration?: number;
      canvasOffsets?: { left?: number; right?: number; top?: number; bottom?: number };
      /**
       * Screen rect (relative to the canvas) covered by a floating panel. The
       * fit uses whichever free area (beside or below it) gives the larger zoom.
       */
      avoidRect?: { x: number; y: number; width: number; height: number } | null;
    },
  ) => void;
  undo: () => boolean;
  redo: () => boolean;
}

export function createDefaultAppState(overrides?: Partial<AppState>): AppState {
  return {
    theme: "light",
    viewBackgroundColor: "#F8F8FA",
    gridSize: 20,
    gridStep: 5,
    gridModeEnabled: true,
    objectsSnapModeEnabled: true,
    scrollX: 0,
    scrollY: 0,
    zoom: { value: 1 },
    selectedElementIds: {},
    currentItemStrokeColor: "#16181D",
    currentItemBackgroundColor: "#FFFFFF",
    currentItemFillStyle: "solid",
    currentItemStrokeWidth: 2,
    currentItemStrokeStyle: "solid",
    currentItemRoughness: 0,
    currentItemOpacity: 100,
    currentItemFontFamily: 2,
    currentItemFontSize: 16,
    currentItemTextAlign: "center",
    currentItemStartArrowhead: null,
    currentItemEndArrowhead: "arrow",
    currentItemRoundness: "round",
    currentItemArrowType: "sharp",
    ...overrides,
  };
}
