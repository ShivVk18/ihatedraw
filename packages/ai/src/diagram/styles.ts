import type { CanvasTone } from "@sketchdoc/core/canvas-theme";
import type { DiagramKind } from "@sketchdoc/core/diagram";
import type { CardShape } from "./types";

/**
 * Role → tone. The role tag is always printed on the card, so the tone is a
 * second signal, never the only one (colour-blind safe, §4).
 */
const ROLE_TONE: Record<string, CanvasTone> = {
  // ink: the main "thing" of a diagram
  service: "ink",
  step: "ink",
  entity: "ink",
  concept: "ink",
  event: "ink",
  cause: "ink",
  part: "ink",
  unit: "ink",
  system: "ink",
  // neutral: secondary items
  client: "neutral",
  idea: "neutral",
  member: "neutral",
  action: "neutral",
  touchpoint: "neutral",
  example: "neutral",
  item: "neutral",
  criterion: "neutral",
  branch: "neutral",
  actor: "neutral",
  period: "neutral",
  thought: "neutral",
  // accent: the centre or root
  database: "accent",
  centre: "accent",
  main: "accent",
  root: "accent",
  claim: "accent",
  milestone: "accent",
  opportunity: "accent",
  gateway: "accent",
  start: "accent",
  end: "accent",
  // warm
  decision: "warm",
  cache: "warm",
  condition: "warm",
  enzyme: "warm",
  effect: "warm",
  threat: "warm",
  // positive / caution
  strength: "positive",
  pro: "positive",
  reason: "positive",
  evidence: "positive",
  output: "positive",
  weakness: "caution",
  con: "caution",
  objection: "caution",
  pain: "caution",
  rebuttal: "neutral",
  // muted, dashed: outside the main flow
  external: "muted",
  queue: "muted",
  worker: "muted",
  input: "muted",
  io: "muted",
  subcause: "muted",
  question: "sticky",
};

export function toneForRole(role: string): CanvasTone {
  return ROLE_TONE[role] ?? "neutral";
}

const ROLE_TAG: Record<string, string> = {
  io: "input / output",
  centre: "topic",
  main: "main idea",
  database: "database",
  subcause: "detail",
  pain: "pain point",
  pro: "pro",
  con: "con",
};

/** The small mono tag printed above the label. */
export function tagForRole(role: string, kind: DiagramKind): string {
  if (kind === "er" && role === "entity") return "table";
  if (kind === "sequence") return ROLE_TAG[role] ?? role;
  return ROLE_TAG[role] ?? role;
}

export function shapeForRole(role: string): CardShape {
  return role === "start" || role === "end" ? "pill" : "card";
}
