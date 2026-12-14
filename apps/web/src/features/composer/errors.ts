import { DiagramGenerationError } from "@sketchdoc/ai/diagram";
import { AIProviderError } from "@sketchdoc/ai/providers";

export type ErrorKind = "invalid_key" | "quota" | "network" | "other";

export function classifyGenerationError(err: unknown): ErrorKind {
  if (err instanceof DiagramGenerationError) {
    if (err.code === "INVALID_KEY" || err.code === "MISSING_KEY") return "invalid_key";
    if (err.code === "RATE_LIMITED") return "quota";
    if (err.code === "NETWORK") return "network";
    return "other";
  }
  if (err instanceof AIProviderError) {
    if (err.code === "INVALID_KEY" || err.code === "MISSING_KEY") return "invalid_key";
    if (err.code === "RATE_LIMIT") return "quota";
    return /failed to fetch|network/i.test(err.message) ? "network" : "other";
  }
  if (err instanceof TypeError) return "network";
  return "other";
}

/** One short line for the bar: the real reason when we know it. */
export function describeGenerationError(err: unknown): string {
  if (err instanceof DiagramGenerationError && err.code === "TIMEOUT") return "Gemini is taking too long — try again in a moment";
  switch (classifyGenerationError(err)) {
    case "invalid_key":
      return "Gemini refused your key — change it and try again";
    case "quota":
      return "Quota reached for this key — wait a minute and try again";
    case "network":
      return "Couldn't reach Gemini — check your connection and try again";
    default:
      return "Something went wrong — try again";
  }
}
