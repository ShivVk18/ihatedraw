import type { AIProviderId, GenerationQualityMode } from "./key-store";
import { parseStructuredDiagram, type AIGenerationMode, type StructuredDiagram } from "./schema";
import { IncrementalEventParser, type AIStreamEvent } from "./stream-protocol";
import type { GenerationMetricsTracker } from "./perf-metrics";

export class AIProviderError extends Error {
  readonly code: "MISSING_KEY" | "INVALID_KEY" | "RATE_LIMIT" | "PROVIDER_ERROR" | "INVALID_OUTPUT" | "ABORTED";

  constructor(
    code: AIProviderError["code"],
    message: string,
  ) {
    super(message);
    this.name = "AIProviderError";
    this.code = code;
  }
}

export interface GenerateDiagramRequest {
  provider: AIProviderId;
  apiKey: string;
  model: string;
  customBaseUrl?: string;
  mode: AIGenerationMode;
  qualityMode?: GenerationQualityMode;
  prompt: string;
  contextSummary?: string;
  signal?: AbortSignal;
  metrics?: GenerationMetricsTracker;
}

function buildSystemPrompt(mode: AIGenerationMode): string {
  if (mode === "explain") {
    return [
      "You are SketchAI, an expert visual diagramming assistant.",
      "Explain the selected diagram elements clearly and concisely.",
      'Respond with pure JSON: { "nodes": [], "edges": [], "explanation": "..." }.',
    ].join(" ");
  }

  return [
    "You are SketchAI, an expert system architect and visual diagramming assistant.",
    `Mode: ${mode}.`,
    "Generate GRAPH SEMANTICS ONLY. Do NOT output x, y, width, height, or any coordinates/positions.",
    "Return ONLY valid JSON matching this schema (no markdown, no prose):",
    '{ "title": string, "groups"?: [{ "id": string, "label": string, "layer"?: "client"|"gateway"|"application"|"business"|"data"|"worker" }], "nodes": [{ "id": string, "label": string, "description"?: string, "shape": "rectangle"|"ellipse"|"diamond"|"text", "layer"?: "client"|"gateway"|"application"|"business"|"data"|"worker", "groupId"?: string }], "edges": [{ "id"?: string, "from": string, "to": string, "label"?: string, "style"?: "solid"|"dashed"|"dotted", "endArrowhead"?: "arrow"|"none" }] }.',
    "Keep node ids short and unique (n1, n2, ...). Never emit duplicate node IDs or self-referencing edges.",
  ].join(" ");
}

export function mapHttpError(status: number, bodyText: string, providerLabel: string): AIProviderError {
  if (status === 401 || status === 403) {
    return new AIProviderError("INVALID_KEY", `${providerLabel}: Invalid or unauthorized API key.`);
  }
  if (status === 429) {
    return new AIProviderError("RATE_LIMIT", `${providerLabel}: Rate limit exceeded. Please wait and retry.`);
  }
  if (status === 503) {
    return new AIProviderError(
      "PROVIDER_ERROR",
      `${providerLabel} is experiencing high demand (503). Please retry or switch models.`,
    );
  }
  return new AIProviderError(
    "PROVIDER_ERROR",
    `${providerLabel} error (${status}): ${bodyText.slice(0, 180) || "Request failed"}`,
  );
}

const GEMINI_FALLBACK_MODELS = [
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash-lite",
] as const;

async function fetchWithTransientRetry(
  url: string,
  init: RequestInit,
): Promise<Response> {
  const res = await fetch(url, init);
  if (res.status !== 503) return res;
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, 900);
    init.signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
  return fetch(url, init);
}

/**
 * Tries the user's selected Gemini model (with a transient 503 retry), and if
 * that preview model is still overloaded (503/429/404), automatically falls
 * back through the remaining Gemini models before surfacing an error.
 */
export async function fetchGeminiWithFallback(
  primaryModel: string,
  endpointSuffix: "generateContent" | "streamGenerateContent?alt=sse",
  init: RequestInit,
): Promise<Response> {
  const candidates = [
    primaryModel,
    ...GEMINI_FALLBACK_MODELS.filter((m) => m !== primaryModel),
  ];

  let lastRes: Response | null = null;
  let primaryStatus: number | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i]!;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:${endpointSuffix}`;
    const res = i === 0 ? await fetchWithTransientRetry(url, init) : await fetch(url, init);
    if (res.ok) return res;
    if (i === 0) primaryStatus = res.status;
    // Prefer preserving a 503/429 from the primary model rather than masking it with a 404 from a fallback
    if (!lastRes || res.status !== 404 || primaryStatus === 404) {
      lastRes = res;
    }
    // Only fall back to another model on overload / rate-limit / unavailable model
    if (res.status !== 503 && res.status !== 429 && res.status !== 404) {
      return res;
    }
  }
  return lastRes!;
}

export async function generateStructuredDiagram(req: GenerateDiagramRequest): Promise<StructuredDiagram> {
  if (req.provider !== "custom" && !req.apiKey.trim()) {
    throw new AIProviderError("MISSING_KEY", "Enter your API key in AI Studio settings before generating.");
  }

  const systemPrompt = buildSystemPrompt(req.mode);
  const userPrompt = req.contextSummary
    ? `Selected canvas context:\n${req.contextSummary}\n\nRequest: ${req.prompt}`
    : req.prompt;

  try {
    let rawText = "";

    if (req.provider === "openai" || req.provider === "custom") {
      const base =
        req.provider === "custom"
          ? (req.customBaseUrl || "https://api.openai.com/v1").replace(/\/+$/, "")
          : "https://api.openai.com/v1";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (req.apiKey) headers.Authorization = `Bearer ${req.apiKey}`;

      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers,
        signal: req.signal,
        body: JSON.stringify({
          model: req.model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          response_format: { type: "json_object" },
          temperature: 0.3,
        }),
      });
      if (!res.ok) throw mapHttpError(res.status, await res.text(), req.provider === "custom" ? "Custom API" : "OpenAI");
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      rawText = data.choices?.[0]?.message?.content ?? "";
    } else if (req.provider === "gemini") {
      const res = await fetchGeminiWithFallback(req.model, "generateContent", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": req.apiKey,
        },
        signal: req.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.3,
          },
        }),
      });
      if (!res.ok) throw mapHttpError(res.status, await res.text(), "Gemini");
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    } else if (req.provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": req.apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        signal: req.signal,
        body: JSON.stringify({
          model: req.model,
          max_tokens: 4096,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        }),
      });
      if (!res.ok) throw mapHttpError(res.status, await res.text(), "Anthropic");
      const data = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      rawText = data.content?.find((c) => c.type === "text")?.text ?? "";
    }

    try {
      return parseStructuredDiagram(rawText);
    } catch {
      throw new AIProviderError("INVALID_OUTPUT", "AI returned invalid diagram JSON. Try regenerating.");
    }
  } catch (err) {
    if (err instanceof AIProviderError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new AIProviderError("ABORTED", "Generation cancelled.");
    }
    throw new AIProviderError(
      "PROVIDER_ERROR",
      err instanceof Error ? err.message : "Network error calling AI provider.",
    );
  }
}

function buildStreamingSystemPrompt(
  mode: AIGenerationMode,
  qualityMode: GenerationQualityMode = "fast",
): string {
  if (mode === "explain") {
    return 'SketchAI assistant. Emit ONE JSON line: {"type":"generation_completed","explanation":"..."}';
  }

  if (qualityMode === "fast") {
    return [
      `SketchAI (${mode}). Output NDJSON only (1 JSON/line, no fences/prose).`,
      "Generate semantics ONLY (no x, y, width, height). Use concise labels and unique IDs.",
      '{"type":"group_created","id":"g1","label":"Group Name","nodeIds":[]}',
      '{"type":"node_created","node":{"id":"n1","label":"...","shape":"rectangle"|"ellipse"|"diamond","layer":"client"|"gateway"|"application"|"business"|"data"|"worker","groupId":"g1"}}',
      '{"type":"edge_created","edge":{"id":"e1","from":"n1","to":"n2","label":"optional"}}',
      '{"type":"generation_completed"}',
    ].join("\n");
  }

  return [
    "You are SketchAI, a system architecture diagramming assistant.",
    `Mode: ${mode}.`,
    "Generate GRAPH SEMANTICS ONLY as NDJSON (1 JSON object/line, NO fences, NO prose). NEVER output x, y, width, height, or coordinates.",
    "Emit events in this order:",
    '1. {"type":"planning_started","title":"Short Title"}',
    '2. Optional groups: {"type":"group_created","id":"g1","label":"Service Group","nodeIds":["n1","n2"]}',
    '3. One line per node: {"type":"node_created","node":{"id":"n1","label":"Node Name","description":"Optional short subtitle","shape":"rectangle"|"ellipse"|"diamond"|"text","layer":"client"|"gateway"|"application"|"business"|"data"|"worker","groupId":"g1"}}',
    '4. One line per edge (ONLY after both endpoints exist, no self-loops, unique id): {"type":"edge_created","edge":{"id":"e1","from":"n1","to":"n2","label":"optional"}}',
    '5. Final line: {"type":"generation_completed","title":"Short Title"}',
  ].join("\n");
}

function extractSseTextDelta(provider: AIProviderId, dataJson: string): string {
  try {
    const parsed = JSON.parse(dataJson) as Record<string, unknown>;
    if (provider === "openai" || provider === "custom") {
      const choices = parsed.choices as Array<{ delta?: { content?: string } }> | undefined;
      return choices?.[0]?.delta?.content ?? "";
    }
    if (provider === "gemini") {
      const candidates = parsed.candidates as
        | Array<{ content?: { parts?: Array<{ text?: string }> } }>
        | undefined;
      return candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    }
    if (provider === "anthropic") {
      if (parsed.type === "content_block_delta") {
        const delta = parsed.delta as { text?: string } | undefined;
        return delta?.text ?? "";
      }
    }
  } catch {
    // Ignore non-JSON SSE keepalives
  }
  return "";
}

/**
 * Streams structured diagram events from the selected BYOK provider.
 * Calls `onEvent` incrementally as each valid NDJSON event arrives.
 */
export async function streamStructuredDiagram(
  req: GenerateDiagramRequest,
  onEvent: (event: AIStreamEvent) => void,
): Promise<void> {
  if (req.provider !== "custom" && !req.apiKey.trim()) {
    throw new AIProviderError("MISSING_KEY", "Enter your API key in AI Studio settings before generating.");
  }

  const qualityMode = req.qualityMode ?? "fast";
  const systemPrompt = buildStreamingSystemPrompt(req.mode, qualityMode);
  const userPrompt = req.contextSummary
    ? `Selected canvas context:\n${req.contextSummary}\n\nRequest: ${req.prompt}`
    : req.prompt;

  onEvent({ type: "generation_started", mode: req.mode, timestamp: Date.now() });

  try {
    let res: Response;
    if (req.provider === "openai" || req.provider === "custom") {
      const base =
        req.provider === "custom"
          ? (req.customBaseUrl || "https://api.openai.com/v1").replace(/\/+$/, "")
          : "https://api.openai.com/v1";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (req.apiKey) headers.Authorization = `Bearer ${req.apiKey}`;
      res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers,
        signal: req.signal,
        body: JSON.stringify({
          model: req.model,
          stream: true,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.3,
        }),
      });
      if (!res.ok) throw mapHttpError(res.status, await res.text(), req.provider === "custom" ? "Custom API" : "OpenAI");
    } else if (req.provider === "gemini") {
      res = await fetchGeminiWithFallback(req.model, "streamGenerateContent?alt=sse", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": req.apiKey,
        },
        signal: req.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.3 },
        }),
      });
      if (!res.ok) throw mapHttpError(res.status, await res.text(), "Gemini");
    } else {
      res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": req.apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        signal: req.signal,
        body: JSON.stringify({
          model: req.model,
          max_tokens: 4096,
          stream: true,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        }),
      });
      if (!res.ok) throw mapHttpError(res.status, await res.text(), "Anthropic");
    }

    if (!res.body) {
      throw new AIProviderError("PROVIDER_ERROR", "Streaming response body unavailable.");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const parser = new IncrementalEventParser();
    let sseBuffer = "";
    let emittedCompleted = false;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });

      let nlIdx: number;
      while ((nlIdx = sseBuffer.indexOf("\n")) !== -1) {
        const line = sseBuffer.slice(0, nlIdx).trim();
        sseBuffer = sseBuffer.slice(nlIdx + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;

        const textDelta = extractSseTextDelta(req.provider, payload);
        if (!textDelta) continue;
        req.metrics?.markFirstToken();
        for (const ev of parser.push(textDelta)) {
          req.metrics?.markFirstValidEvent();
          if (ev.type === "generation_completed") emittedCompleted = true;
          onEvent(ev);
        }
      }
    }

    for (const ev of parser.flush()) {
      req.metrics?.markFirstValidEvent();
      if (ev.type === "generation_completed") emittedCompleted = true;
      onEvent(ev);
    }

    req.metrics?.markModelCompleted();
    if (!emittedCompleted) {
      onEvent({ type: "generation_completed" });
    }
  } catch (err) {
    if (err instanceof AIProviderError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new AIProviderError("ABORTED", "Generation cancelled.");
    }
    throw new AIProviderError(
      "PROVIDER_ERROR",
      err instanceof Error ? err.message : "Network error calling AI provider.",
    );
  }
}
