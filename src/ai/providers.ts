import type { AIProviderId } from "./key-store";
import { parseStructuredDiagram, type AIGenerationMode, type StructuredDiagram } from "./schema";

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
  prompt: string;
  contextSummary?: string;
  signal?: AbortSignal;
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
