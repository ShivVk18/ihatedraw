/**
 * The field-aware context every agent run gets (§6): the board's mode, the
 * user's field and level, and the language to answer in.
 */
import { z } from "zod";
import { boardModeSchema, levelSchema, type BoardMode, type UserLevel, type UserProfile } from "./profile";

export { boardModeSchema, levelSchema, userLevelSchema } from "./profile";
export type { BoardMode, UserLevel } from "./profile";

/**
 * A BCP 47 language tag ("en", "hi", "hi-Latn", "ta", "en-IN"). Wider than the
 * UI's `languageSchema`: the AI answers in whatever language the user writes in.
 */
export const languageTagSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/, "Expected a language tag such as en, hi or hi-Latn");

export const agentContextSchema = z.object({
  mode: boardModeSchema,
  field: z.string().trim().max(60).optional(),
  level: levelSchema,
  language: languageTagSchema.default("en"),
});
export type AgentContext = z.infer<typeof agentContextSchema>;
export type AgentContextInput = z.input<typeof agentContextSchema>;

export const DEFAULT_AGENT_CONTEXT: AgentContext = { mode: "personal", level: "college", language: "en" };

/** Builds the context from what the UI knows; board values win over the profile. */
export function buildAgentContext(input: {
  board?: { mode?: BoardMode | null; field?: string | null; language?: string | null } | null;
  profile?: Pick<UserProfile, "field" | "level" | "language"> | null;
}): AgentContext {
  const { board, profile } = input;
  const field = board?.field ?? profile?.field ?? undefined;
  const level: UserLevel = profile?.level ?? DEFAULT_AGENT_CONTEXT.level;
  const parsed = agentContextSchema.safeParse({
    mode: board?.mode ?? DEFAULT_AGENT_CONTEXT.mode,
    level,
    language: board?.language ?? profile?.language ?? DEFAULT_AGENT_CONTEXT.language,
    ...(field ? { field } : {}),
  });
  return parsed.success ? parsed.data : DEFAULT_AGENT_CONTEXT;
}
