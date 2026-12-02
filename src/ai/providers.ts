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
    "You are SketchAI, an expert visual diagramming assistant.",
    `Mode: ${mode}.`,
    "Return ONLY valid JSON matching this schema (no markdown, no prose):",
    '{ "title": string, "nodes": [{ "id": string, "label": string, "shape": "rectangle"|"ellipse"|"diamond"|"text", "x"?: number, "y"?: number, "width"?: number, "height"?: number, "strokeColor"?: string, "backgroundColor"?: string, "fillStyle"?: "hachure"|"solid" }], "edges": [{ "from": string, "to": string, "label"?: string, "style"?: "solid"|"dashed"|"dotted", "endArrowhead"?: "arrow"|"none" }] }.',
    "Use warm muted colors (#1f1d1a stroke, #f7e6de / #e9e5de / #e3f1e8 / #e6eef5 fills). Keep node ids short and unique.",
  ].join(" ");
}

function mapHttpError(status: number, bodyText: string, providerLabel: string): AIProviderError {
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

async function fetchWithTransientRetry(
  url: string,
  init: RequestInit,
): Promise<Response> {
  const res = await fetch(url, init);
  if (res.status !== 503) return res;
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, 1200);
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
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:generateContent`;
      const res = await fetchWithTransientRetry(url, {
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
      "Use concise 1-3 word labels. Emit first node_created immediately on line 1:",
      '{"type":"node_created","node":{"id":"n1","label":"...","shape":"rectangle"|"ellipse"|"diamond"}}',
      '{"type":"edge_created","edge":{"from":"n1","to":"n2"}}',
      '{"type":"generation_completed"}',
    ].join("\n");
  }

  return [
    "You are SketchAI, a visual diagramming assistant.",
    `Mode: ${mode}.`,
    "Stream your response as NDJSON (one complete JSON object per line, NO markdown fences, NO extra prose).",
    "Emit events in this exact order:",
    '1. {"type":"planning_started","title":"Short Title"}',
    '2. One line per node: {"type":"node_created","node":{"id":"n1","label":"Rich Label","shape":"rectangle"|"ellipse"|"diamond"|"text","strokeColor":"#2B2A28","backgroundColor":"#FFFFFF"|"#F8F6F2"|"#FCE8E1"|"#E3F1E8"|"#E6EEF5"}}',
    '3. One line per edge (ONLY after both endpoint nodes were emitted): {"type":"edge_created","edge":{"from":"n1","to":"n2","label":"optional"}}',
    '4. Final line: {"type":"generation_completed","title":"Short Title"}',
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
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:streamGenerateContent?alt=sse`;
      res = await fetchWithTransientRetry(url, {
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
