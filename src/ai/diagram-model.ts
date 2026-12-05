/**
 * Asks the model WHAT goes in a diagram and returns a validated, repaired
 * DiagramSpec. Gemini uses native structured output (responseSchema); other
 * providers get the schema as text. One retry with the validation error.
 */
import { AIProviderError, fetchGeminiWithFallback, mapHttpError } from "./providers";
import type { AIProviderId, GenerationQualityMode } from "./key-store";
import {
  DIAGRAM_RESPONSE_SCHEMA,
  DiagramParseError,
  parseDiagramSpec,
  parseDiagramSpecLenient,
  type DiagramSpec,
} from "./schema";
import {
  DIAGRAM_SCHEMA_HINT,
  DIAGRAM_SYSTEM_PROMPT,
  buildDiagramUserMessage,
  buildRepairMessage,
} from "./prompts";

export interface DiagramModelRequest {
  provider: AIProviderId;
  apiKey: string;
  model: string;
  quality: GenerationQualityMode;
  prompt: string;
  contextSummary?: string;
  customBaseUrl?: string;
  signal?: AbortSignal;
}

export interface DiagramModelResult {
  spec: DiagramSpec;
  timings: { modelMs: number; parseMs: number; attempts: number };
}

type Turn = { role: "user" | "model"; text: string };

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

async function callGemini(req: DiagramModelRequest, turns: Turn[]): Promise<string> {
  const generationConfig: Record<string, unknown> = {
    responseMimeType: "application/json",
    responseSchema: DIAGRAM_RESPONSE_SCHEMA,
    temperature: 0.2,
  };
  // Fast mode: keep reasoning short; the schema + layout do the heavy lifting.
  if (req.quality === "fast") generationConfig.thinkingConfig = { thinkingLevel: "low" };

  const send = (config: Record<string, unknown>) =>
    fetchGeminiWithFallback(req.model, "generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": req.apiKey },
      signal: req.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: DIAGRAM_SYSTEM_PROMPT }] },
        contents: turns.map((t) => ({ role: t.role, parts: [{ text: t.text }] })),
        generationConfig: config,
      }),
    });

  let res = await send(generationConfig);
  if (res.status === 400 && "thinkingConfig" in generationConfig) {
    // Older / lite models may reject thinkingLevel: retry without it.
    const body = await res.clone().text();
    if (/thinking/i.test(body)) {
      const { thinkingConfig: _drop, ...rest } = generationConfig;
      void _drop;
      res = await send(rest);
    }
  }
  if (!res.ok) throw mapHttpError(res.status, await res.text(), "Gemini");
  const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  return parts.filter((p) => !p.thought).map((p) => p.text ?? "").join("");
}

async function callOpenAICompatible(req: DiagramModelRequest, turns: Turn[]): Promise<string> {
  const base =
    req.provider === "custom" ? (req.customBaseUrl || "https://api.openai.com/v1").replace(/\/+$/, "") : "https://api.openai.com/v1";
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (req.apiKey) headers.Authorization = `Bearer ${req.apiKey}`;
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers,
    signal: req.signal,
    body: JSON.stringify({
      model: req.model,
      messages: [
        { role: "system", content: `${DIAGRAM_SYSTEM_PROMPT}\n\n${DIAGRAM_SCHEMA_HINT}` },
        ...turns.map((t) => ({ role: t.role === "model" ? "assistant" : "user", content: t.text })),
      ],
      response_format: { type: "json_object" },
      temperature: 0.2,
    }),
  });
  if (!res.ok) throw mapHttpError(res.status, await res.text(), req.provider === "custom" ? "Custom API" : "OpenAI");
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return data.choices?.[0]?.message?.content ?? "";
}

async function callAnthropic(req: DiagramModelRequest, turns: Turn[]): Promise<string> {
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
      system: `${DIAGRAM_SYSTEM_PROMPT}\n\n${DIAGRAM_SCHEMA_HINT}`,
      messages: turns.map((t) => ({ role: t.role === "model" ? "assistant" : "user", content: t.text })),
    }),
  });
  if (!res.ok) throw mapHttpError(res.status, await res.text(), "Anthropic");
  const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
  return data.content?.find((c) => c.type === "text")?.text ?? "";
}

function callModel(req: DiagramModelRequest, turns: Turn[]): Promise<string> {
  if (req.provider === "gemini") return callGemini(req, turns);
  if (req.provider === "anthropic") return callAnthropic(req, turns);
  return callOpenAICompatible(req, turns);
}

export async function generateDiagramSpec(req: DiagramModelRequest): Promise<DiagramModelResult> {
  if (req.provider !== "custom" && !req.apiKey.trim()) {
    throw new AIProviderError("MISSING_KEY", "Enter your API key in AI Studio settings before generating.");
  }
  const turns: Turn[] = [{ role: "user", text: buildDiagramUserMessage(req.prompt, req.quality, req.contextSummary) }];
  let modelMs = 0;
  let parseMs = 0;

  try {
    let raw = "";
    for (let attempt = 1; attempt <= 2; attempt++) {
      const t0 = now();
      raw = await callModel(req, turns);
      modelMs += now() - t0;

      const p0 = now();
      try {
        const spec = parseDiagramSpec(raw);
        parseMs += now() - p0;
        return { spec, timings: { modelMs: Math.round(modelMs), parseMs: Math.round(parseMs), attempts: attempt } };
      } catch (err) {
        parseMs += now() - p0;
        if (!(err instanceof DiagramParseError) || attempt === 2) break;
        turns.push({ role: "model", text: raw }, { role: "user", text: buildRepairMessage(err.detail) });
      }
    }
    // Both strict attempts failed: accept what we can and repair it.
    const p0 = now();
    try {
      const spec = parseDiagramSpecLenient(raw);
      parseMs += now() - p0;
      return { spec, timings: { modelMs: Math.round(modelMs), parseMs: Math.round(parseMs), attempts: 2 } };
    } catch {
      throw new AIProviderError("INVALID_OUTPUT", "The AI returned a diagram we couldn’t read. Try regenerating.");
    }
  } catch (err) {
    if (err instanceof AIProviderError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new AIProviderError("ABORTED", "Generation cancelled.");
    }
    throw new AIProviderError("PROVIDER_ERROR", err instanceof Error ? err.message : "Network error calling AI provider.");
  }
}
