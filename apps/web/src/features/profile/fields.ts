import type { BoardMode } from "@sketchdoc/ui/labels";
import type { UseCase } from "./types";

export interface Suggestion {
  slug: string;
  prompt: string;
}

/** Field suggestions shown in onboarding, by use case. */
export const FIELD_SUGGESTIONS: Record<UseCase, readonly string[]> = {
  study: ["Biology", "Medicine", "Chemistry", "Physics", "Computer science", "Commerce", "Law", "History", "Arts"],
  teaching: ["Biology", "Mathematics", "Science", "History", "English", "Commerce"],
  research: ["Biology", "Medicine", "Social sciences", "Engineering", "Economics", "Humanities"],
  team: ["Product", "Marketing", "Operations", "Sales", "Engineering"],
  tech: ["Web development", "Backend", "Data", "Mobile", "DevOps"],
  business: ["Retail", "Food and restaurants", "Services", "E-commerce", "Consulting"],
  design: ["Product design", "Architecture", "Interior design", "Graphic design"],
  personal: ["Travel", "Fitness", "Money", "Events"],
  other: ["Biology", "Business", "Computer science", "Law", "Arts"],
};

const EVERYONE: Suggestion[] = [
  { slug: "/mind-map", prompt: "Mind map of " },
  { slug: "/timeline", prompt: "Timeline of " },
  { slug: "/plan", prompt: "Step-by-step plan for " },
  { slug: "/study-sheet", prompt: "Study sheet on " },
];

const BY_FIELD: Array<{ match: RegExp; chips: Suggestion[] }> = [
  {
    match: /bio|medic|nurs|life|chem|physic|science/i,
    chips: [
      { slug: "/krebs-cycle", prompt: "The Krebs cycle, step by step" },
      { slug: "/cell-division", prompt: "Stages of cell division (mitosis)" },
      { slug: "/lab-report", prompt: "Lab report outline for " },
    ],
  },
  {
    match: /business|commerce|retail|food|market|sales|e-?commerce|consult|econom/i,
    chips: [
      { slug: "/swot", prompt: "SWOT analysis for " },
      { slug: "/customer-journey", prompt: "Customer journey for " },
      { slug: "/pitch", prompt: "Pitch outline for " },
    ],
  },
  {
    match: /computer|software|web|backend|data|mobile|devops|engineer|tech/i,
    chips: [
      { slug: "/system-design", prompt: "System design for " },
      { slug: "/erd", prompt: "Entity-relationship diagram for " },
      { slug: "/user-flow", prompt: "User flow for " },
    ],
  },
];

const BY_MODE: Partial<Record<BoardMode, Suggestion[]>> = {
  study: BY_FIELD[0]!.chips,
  business: BY_FIELD[1]!.chips,
  tech: BY_FIELD[2]!.chips,
  team: BY_FIELD[2]!.chips,
};

/** Dashboard chips: from the field when it matches, else the mode, plus the ones for everyone. */
export function suggestionsFor(field: string | null, mode: BoardMode): Suggestion[] {
  const byField = field ? BY_FIELD.find((f) => f.match.test(field))?.chips : undefined;
  return [...(byField ?? BY_MODE[mode] ?? []), ...EVERYONE];
}
