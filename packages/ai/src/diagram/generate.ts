import { agentContextSchema, type AgentContextInput } from "@sketchdoc/core/context";
import type { Diagram, DiagramKind } from "@sketchdoc/core/diagram";
import { DIAGRAM_SYSTEM_PROMPT, buildDiagramUserMessage, buildRepairMessage, diagramResponseJsonSchema } from "./prompt";
import { DiagramParseError, repairDiagram } from "./repair";
import { DiagramGenerationError, type ModelAttachment, type ModelTransport, type ModelTurn } from "./transport";

export interface GenerateDiagramOptions {
  transport: ModelTransport;
  /** Default "fast". */
  quality?: "fast" | "detailed";
  /** Force a kind (the user picked it); otherwise the model chooses. */
  kind?: DiagramKind;
  /** ≤600 chars describing what is already on the board. */
  boardSummary?: string;
  /** Extra shaping for outputs that are not one kind (e.g. notes, flashcards). */
  formatHint?: string;
  /** Files attached to the prompt; sent with the first request. */
  attachments?: readonly ModelAttachment[];
  signal?: AbortSignal;
}

export interface GeneratedDiagram {
  diagram: Diagram;
  repairs: string[];
  model: string;
  timings: { modelMs: number; repairMs: number; attempts: 1 | 2 };
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

const isAbort = (err: unknown) =>
  (err instanceof DOMException && err.name === "AbortError") || (err instanceof Error && err.name === "AbortError");

/**
 * Asks the model WHAT goes in the diagram, then validates and repairs it.
 * One retry with the validation error appended; throws DiagramGenerationError.
 */
export async function generateDiagram(
  prompt: string,
  context: AgentContextInput,
  opts: GenerateDiagramOptions,
): Promise<GeneratedDiagram> {
  const ctx = agentContextSchema.parse(context);
  if (!prompt.trim()) throw new DiagramGenerationError("INVALID_OUTPUT", "Describe what you want a diagram of.");
  const quality = opts.quality ?? "fast";
  const turns: ModelTurn[] = [
    {
      role: "user",
      text: buildDiagramUserMessage(prompt, ctx, {
        quality,
        ...(opts.kind ? { kind: opts.kind } : {}),
        ...(opts.boardSummary ? { boardSummary: opts.boardSummary } : {}),
        ...(opts.formatHint ? { formatHint: opts.formatHint } : {}),
        ...(opts.attachments?.length ? { attachmentNames: opts.attachments.map((a) => a.name) } : {}),
      }),
    },
  ];
  const responseJsonSchema = diagramResponseJsonSchema(opts.kind);
  let modelMs = 0;
  let repairMs = 0;

  for (let attempt = 1 as 1 | 2; ; attempt = 2) {
    if (opts.signal?.aborted) throw new DiagramGenerationError("ABORTED", "Generation cancelled.");
    const t0 = now();
    let res;
    try {
      res = await opts.transport({
        system: DIAGRAM_SYSTEM_PROMPT,
        turns,
        responseJsonSchema,
        quality,
        temperature: 0.2,
        ...(opts.attachments?.length ? { attachments: opts.attachments } : {}),
        ...(opts.signal ? { signal: opts.signal } : {}),
      });
    } catch (err) {
      if (err instanceof DiagramGenerationError) throw err;
      if (isAbort(err) || opts.signal?.aborted) throw new DiagramGenerationError("ABORTED", "Generation cancelled.");
      // fetch() rejects with a TypeError when the request never reached the provider.
      if (err instanceof TypeError) throw new DiagramGenerationError("NETWORK", err.message || "Network error calling the AI.");
      throw new DiagramGenerationError("PROVIDER_ERROR", err instanceof Error ? err.message : "Network error calling the AI.");
    }
    modelMs += now() - t0;

    const r0 = now();
    try {
      const { diagram, repairs } = repairDiagram(res.text, opts.kind ? { kind: opts.kind } : {});
      repairMs += now() - r0;
      return {
        diagram,
        repairs,
        model: res.model,
        timings: { modelMs: Math.round(modelMs), repairMs: Math.round(repairMs), attempts: attempt },
      };
    } catch (err) {
      repairMs += now() - r0;
      if (!(err instanceof DiagramParseError)) throw err;
      if (attempt === 2) {
        throw new DiagramGenerationError("INVALID_OUTPUT", "The AI returned a diagram we couldn't read. Try again.");
      }
      turns.push({ role: "model", text: res.text }, { role: "user", text: buildRepairMessage(err.detail) });
    }
  }
}
