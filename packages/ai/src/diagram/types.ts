import type { Diagram, DiagramEdge, DiagramGroup, DiagramNode } from "@sketchdoc/core/diagram";

export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  width: number;
  height: number;
}

export type LayoutRecipeId =
  | "layered"
  | "tree"
  | "process"
  | "cycle"
  | "radialTree"
  | "timeline"
  | "matrix"
  | "journey"
  | "fishbone"
  | "sequence"
  | "labelled";

/** How a card is drawn. Chosen by the recipe from the node's role. */
export type CardShape = "card" | "pill" | "chip";

export interface CardText {
  /** Small mono tag above the label (the role, in plain words). */
  tag: string;
  labelLines: string[];
  noteLines: string[];
  fieldLines: string[];
}

export interface LaidOutNode extends Box {
  id: string;
  node: DiagramNode;
  shape: CardShape;
  text: CardText;
  /** Mind-map branch / journey stage etc.: the group used for colouring when there is no container. */
  branch?: string;
  /** Labelled diagrams: the number printed on the pin and the card. */
  pin?: number;
}

export interface LaidOutGroup extends Box {
  id: string;
  group: DiagramGroup;
  /** false: the group is only a band or a heading (no container rect drawn, members not framed). */
  container: boolean;
  /** Where the group name goes. */
  labelBox: Box;
}

export interface LaidOutEdge {
  id: string;
  edge: DiagramEdge;
  /** Absolute polyline; first point on the source card's border, last on the target's. */
  points: Point[];
  /** false: straight / angled segments (cycle, mind map); true: orthogonal elbows. */
  orthogonal: boolean;
  /**
   * Bound element ids. Normally the cards; sequence messages bind to
   * activation bars (decorations with `bindable`).
   */
  fromElement: string;
  toElement: string;
  label?: Box;
}

export interface LaidOutDecoration {
  id: string;
  kind: "line" | "text" | "frame" | "bar" | "pin" | "chip";
  box: Box;
  /** For lines: absolute points. */
  points?: Point[];
  text?: string;
  /** Text size override (default: group label size). */
  fontSize?: number;
  dashed?: boolean;
  /** Arrows may bind to it (sequence activation bars). */
  bindable?: boolean;
  /** Counts as an obstacle in the overlap checks (texts, frames, pins). */
  solid?: boolean;
  /** Tone name for bars, pins and chips. */
  tone?: string;
  arrowhead?: boolean;
}

export interface DiagramGraph {
  diagram: Diagram;
  recipe: LayoutRecipeId;
  nodes: LaidOutNode[];
  groups: LaidOutGroup[];
  edges: LaidOutEdge[];
  decorations: LaidOutDecoration[];
  bounds: Box;
  /** Node ids in the order they should appear when animating. */
  drawOrder: string[];
}
