/**
 * Model transports. `generateDiagram` only sees `ModelTransport`, so the same
 * engine runs with the user's key in the browser (Wave 1) and with a server
 * key in the worker (Wave 2).
 */
import { toOpenApiSchema } from "./prompt";

export interface ModelTurn {
  role: "user" | "model";
  text: string;
}

/** A file the user attached to the prompt, sent inline to the model. */
export interface ModelAttachment {
  name: string;
  mimeType: string;
  /** Base64, no data: prefix. */
  data: string;
}

export interface ModelRequest {
  system: string;
  turns: ModelTurn[];
  /** Added to the first user turn (images, PDFs, text files). */
  attachments?: readonly ModelAttachment[];
  responseJsonSchema: Record<string, unknown>;
  quality: "fast" | "detailed";
  temperature: number;
  signal?: AbortSignal;
  /** Overrides how much the model thinks first. "minimal" suits short texts. */
  thinking?: "minimal" | "low";
  /** Streams the answer: called with all the text so far. Starts over if another model takes over. */
  onText?: (soFar: string) => void;
}

export interface ModelResponse {
  text: string;
  model: string;
  usage?: { inputTokens: number; outputTokens: number };
}

export type ModelTransport = (req: ModelRequest) => Promise<ModelResponse>;

export type DiagramErrorCode = "MISSING_KEY" | "INVALID_KEY" | "ABORTED" | "INVALID_OUTPUT" | "RATE_LIMITED" | "NETWORK" | "TIMEOUT" | "PROVIDER_ERROR";

export class DiagramGenerationError extends Error {
  constructor(
    readonly code: DiagramErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DiagramGenerationError";
  }
}

export function httpError(status: number, body: string, provider = "Gemini"): DiagramGenerationError {
  const badKey = status === 400 && /API_KEY_INVALID|API key not valid/i.test(body);
  if (status === 401 || status === 403 || badKey) return new DiagramGenerationError("INVALID_KEY", `${provider}: the API key was refused.`);
  if (status === 429) return new DiagramGenerationError("RATE_LIMITED", `${provider}: too many requests. Wait a moment and try again.`);
  if (status === 503) return new DiagramGenerationError("PROVIDER_ERROR", `${provider} is busy right now (503). Try again.`);
  return new DiagramGenerationError("PROVIDER_ERROR", `${provider} error (${status}): ${body.slice(0, 180) || "request failed"}`);
}

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
/** Tried in order when the chosen model is overloaded, rate-limited or missing. */
const GEMINI_FALLBACKS = ["gemini-3.6-flash", "gemini-3.1-flash-lite"] as const;

export interface GeminiTransportOptions {
  apiKey: string;
  model: string;
  /** Injected for tests and for runtimes without a global fetch. */
  fetch?: typeof fetch;
  /** Fall back to other Flash models on 503/429/404 (default true). */
  fallback?: boolean;
  /** Give up on a model that sends nothing for this long, and try the next one (default: wait). The last one gets 4× as long. */
  stallMs?: number;
}

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

const textOf = (data: GeminiResponse): string =>
  (data.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("");

/** Reads a `?alt=sse` answer, reporting the text as it grows. */
async function readStream(res: Response, onText: (soFar: string) => void, onChunk: () => void): Promise<GeminiResponse> {
  let text = "";
  let usageMetadata: GeminiResponse["usageMetadata"];
  let buffer = "";
  const take = (line: string) => {
    if (!line.startsWith("data:")) return;
    const data = JSON.parse(line.slice(5)) as GeminiResponse & { error?: { code?: number; message?: string } };
    if (data.error) throw httpError(data.error.code ?? 500, data.error.message ?? "");
    usageMetadata = data.usageMetadata ?? usageMetadata;
    const more = textOf(data);
    if (more) onText((text += more));
  };
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    onChunk();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = done ? "" : lines.pop()!;
    lines.forEach(take);
    if (done) break;
  }
  return { candidates: [{ content: { parts: [{ text }] } }], ...(usageMetadata ? { usageMetadata } : {}) };
}

export function createGeminiTransport(opts: GeminiTransportOptions): ModelTransport {
  const doFetch = opts.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  return async (req) => {
    if (!opts.apiKey.trim()) throw new DiagramGenerationError("MISSING_KEY", "Add your Gemini API key before generating.");

    const body = (config: Record<string, unknown>) =>
      JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: req.turns.map((t, i) => ({
          role: t.role,
          parts: [
            ...(i === 0 && req.attachments?.length
              ? req.attachments.map((a) => ({ inlineData: { mimeType: a.mimeType, data: a.data } }))
              : []),
            { text: t.text },
          ],
        })),
        generationConfig: config,
      });

    let config: Record<string, unknown> = {
      responseMimeType: "application/json",
      responseJsonSchema: req.responseJsonSchema,
      temperature: req.temperature,
      ...(req.thinking || req.quality === "fast" ? { thinkingConfig: { thinkingLevel: req.thinking ?? "low" } } : {}),
    };

    // One stall timer per request; any sign of life restarts it.
    let stalled: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let patience = opts.stallMs;
    const alive = () => {
      clearTimeout(timer);
      const current = stalled;
      if (patience && current) timer = setTimeout(() => current.abort(), patience);
    };

    const call = (model: string, cfg: Record<string, unknown>) => {
      stalled = opts.stallMs ? new AbortController() : null;
      alive();
      const signals = [req.signal, stalled?.signal].filter((s) => s !== undefined);
      return doFetch(`${GEMINI_BASE}/${encodeURIComponent(model)}:${req.onText ? "streamGenerateContent?alt=sse" : "generateContent"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": opts.apiKey },
        body: body(cfg),
        ...(signals.length > 0 ? { signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0]! } : {}),
      });
    };

    const models = opts.fallback === false ? [opts.model] : [opts.model, ...GEMINI_FALLBACKS.filter((m) => m !== opts.model)];
    let last: { status: number; text: string } | null = null;
    for (const [i, model] of models.entries()) {
      // Nobody is left to take over from the last model, so wait longer for it.
      if (opts.stallMs && models.length > 1 && i === models.length - 1) patience = opts.stallMs * 4;
      try {
        let res = await call(model, config);
        // Older models reject thinkingLevel or responseJsonSchema: adapt once and retry.
        for (let adapt = 0; adapt < 3 && res.status === 400; adapt++) {
          const text = await res.clone().text();
          if (/thinking/i.test(text) && "thinkingConfig" in config) {
            const { thinkingConfig, ...rest } = config;
            // Without any setting some models think the longest, so step down first.
            const minimal = (thinkingConfig as { thinkingLevel?: string }).thinkingLevel === "minimal";
            config = minimal ? { ...rest, thinkingConfig: { thinkingLevel: "low" } } : rest;
          } else if (/too many states|schema.*(too (large|complex)|exceed)/i.test(text) && ("responseJsonSchema" in config || "responseSchema" in config)) {
            // Gemini can't compile the schema: fall back to plain JSON mode. The prompt
            // describes the format, and repair + validation still guard the result.
            const { responseJsonSchema: _a, responseSchema: _b, ...rest } = config as Record<string, unknown>;
            void _a;
            void _b;
            config = rest as typeof config;
          } else if (/responseJsonSchema|response_json_schema/i.test(text) && "responseJsonSchema" in config) {
            const { responseJsonSchema: schema, ...rest } = config;
            config = { ...rest, responseSchema: toOpenApiSchema(schema) };
          } else break;
          res = await call(model, config);
        }
        if (res.ok) {
          const data = req.onText ? await readStream(res, req.onText, alive) : ((await res.json()) as GeminiResponse);
          const text = textOf(data);
          const usage = data.usageMetadata;
          return {
            text,
            model,
            ...(usage ? { usage: { inputTokens: usage.promptTokenCount ?? 0, outputTokens: usage.candidatesTokenCount ?? 0 } } : {}),
          };
        }
        last = { status: res.status, text: await res.text() };
        if (![503, 429, 404].includes(res.status)) break;
      } catch (err) {
        // Cancelled by the caller, or a real failure: stop. Stalled: try the next model.
        if (req.signal?.aborted || !(stalled as AbortController | null)?.signal.aborted) throw err;
        last = null;
      } finally {
        clearTimeout(timer);
      }
    }
    if (!last) throw new DiagramGenerationError("TIMEOUT", "Gemini took too long to answer.");
    throw httpError(last.status, last.text);
  };
}

/**
 * Cheap key check for the composer's Save step: lists one model, which costs
 * no tokens. Resolves when Gemini accepts the key; otherwise throws a
 * DiagramGenerationError (INVALID_KEY, RATE_LIMITED, NETWORK or PROVIDER_ERROR).
 */
export async function checkGeminiKey(apiKey: string, opts: { fetch?: typeof fetch; signal?: AbortSignal } = {}): Promise<void> {
  const key = apiKey.trim();
  if (!key) throw new DiagramGenerationError("MISSING_KEY", "Add your Gemini API key.");
  const doFetch = opts.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  let res: Response;
  try {
    res = await doFetch(`${GEMINI_BASE}?pageSize=1`, {
      method: "GET",
      headers: { "x-goog-api-key": key },
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
  } catch (err) {
    if (opts.signal?.aborted) throw new DiagramGenerationError("ABORTED", "Key check cancelled.");
    throw new DiagramGenerationError("NETWORK", err instanceof Error ? err.message : "Network error calling Gemini.");
  }
  if (res.ok) return;
  throw httpError(res.status, await res.text());
}

/**
 * Replays canned responses in order (the last one repeats). For tests, demos
 * and the offline eval.
 */
export function createFixtureTransport(responses: readonly string[], model = "fixture"): ModelTransport & { calls: ModelRequest[] } {
  const calls: ModelRequest[] = [];
  const transport = (async (req: ModelRequest) => {
    if (req.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    calls.push(req);
    const text = responses[Math.min(calls.length - 1, responses.length - 1)] ?? "";
    return { text, model };
  }) as ModelTransport & { calls: ModelRequest[] };
  transport.calls = calls;
  return transport;
}
