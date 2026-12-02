import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AIProviderId } from "../key-store";
import { canvasCommandSchema, type CanvasCommand } from "./schema";
import { getElementDisplayLabel } from "./target-resolver";

export interface CompactElementMeta {
  id: string;
  type: string;
  label: string;
  fill?: string;
  stroke?: string;
  selected: boolean;
  groupIds: string[];
}

export interface LLMCommandPlanRequest {
  provider: AIProviderId;
  apiKey: string;
  model: string;
  customBaseUrl?: string;
  prompt: string;
  elements: readonly ExcalidrawElement[];
  selectedIds: Record<string, boolean>;
  signal?: AbortSignal;
}

export type LLMCommandPlanResult =
  | { kind: "command"; command: CanvasCommand }
  | { kind: "not_a_command" }
  | { kind: "error"; message: string };

export function buildCompactCanvasMetadata(
  elements: readonly ExcalidrawElement[],
  selectedIds: Record<string, boolean>,
  limit = 60,
): CompactElementMeta[] {
  const result: CompactElementMeta[] = [];
  for (const el of elements) {
    if (el.isDeleted) continue;
    if (el.type === "text" && (el as { containerId?: string | null }).containerId) {
      continue;
    }
    result.push({
      id: el.id,
      type: el.type,
      label: getElementDisplayLabel(el, elements),
      fill: el.backgroundColor !== "transparent" ? el.backgroundColor : undefined,
      stroke: el.strokeColor,
      selected: Boolean(selectedIds[el.id]),
      groupIds: el.groupIds ? [...el.groupIds] : [],
    });
    if (result.length >= limit) break;
  }
  return result;
}

const COMMAND_PLANNER_SYSTEM_PROMPT = [
  "You are SketchAI's canvas command planner.",
  "Given a user instruction and compact canvas element metadata, decide if the user wants to execute a canvas manipulation command OR generate a new diagram.",
  "Return ONLY valid JSON (no markdown, no prose):",
  '- If it is a canvas manipulation/edit/history/layout/deletion/creation/transformation command, return: { "kind": "command", "command": <CanvasCommand> }.',
  '- If the user is asking to generate a brand-new multi-node diagram or explain concepts, return: { "kind": "diagram_generation" }.',
  "Allowed command.type values:",
  "undo, redo, undo_last_ai, restore_previous,",
  "delete_elements (target, reconnectEdges?), delete_connectors, delete_group (target), clear_canvas,",
  "create_shape (shape: rectangle|ellipse|diamond, label?, fill?, stroke?), create_text (text), create_connector (from, to, label?),",
  "duplicate_elements (target), group_elements (target),",
  "move_elements (target, dx, dy), resize_elements (target, width?, height?, matchUniform?), rotate_elements (target, angleDeg),",
  "style_elements (target, fill?, stroke?, fontFamily?, opacity?), align_elements (target, axis: left|center-h|right|top|center-v|bottom),",
  "distribute_elements (target, axis: horizontal|vertical), rename_node (target, newLabel),",
  "reorganize_diagram (direction?: DOWN|RIGHT), change_layout_direction (direction: DOWN|RIGHT), simplify_diagram, add_missing_connections, remove_unnecessary_connections, expand_section (target?, prompt?).",
  "TargetQuery shape: { kind: selection|by_ids|by_name|by_type|by_color|by_spatial|by_ordinal|by_group|all, ids?, name?, elementType?, color?, spatial?: left|right|top|bottom, ordinal?, groupId? }.",
  "When referencing an item by its visible label, prefer { kind: 'by_ids', ids: ['<exact id from metadata>'] } if unambiguous, or { kind: 'by_name', name: '...' }.",
].join(" ");

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  return JSON.parse(candidate);
}

export async function planCanvasCommandWithLLM(
  req: LLMCommandPlanRequest,
): Promise<LLMCommandPlanResult> {
  if (req.provider !== "custom" && !req.apiKey.trim()) {
    return { kind: "not_a_command" };
  }

  const meta = buildCompactCanvasMetadata(req.elements, req.selectedIds);
  const userPrompt = `Canvas elements (${meta.length}): ${JSON.stringify(meta)}\n\nInstruction: ${req.prompt}`;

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
            { role: "system", content: COMMAND_PLANNER_SYSTEM_PROMPT },
            { role: "user", content: userPrompt },
          ],
          response_format: { type: "json_object" },
          temperature: 0.1,
        }),
      });
      if (!res.ok) return { kind: "error", message: `LLM planner error (${res.status})` };
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      rawText = data.choices?.[0]?.message?.content ?? "";
    } else if (req.provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:generateContent`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": req.apiKey,
        },
        signal: req.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: COMMAND_PLANNER_SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1,
          },
        }),
      });
      if (!res.ok) return { kind: "error", message: `Gemini planner error (${res.status})` };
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
          max_tokens: 1024,
          system: COMMAND_PLANNER_SYSTEM_PROMPT,
          messages: [{ role: "user", content: userPrompt }],
        }),
      });
      if (!res.ok) return { kind: "error", message: `Anthropic planner error (${res.status})` };
      const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
      rawText = data.content?.find((c) => c.type === "text")?.text ?? "";
    }

    if (!rawText) return { kind: "not_a_command" };
    const parsedJson = extractJsonObject(rawText) as { kind?: string; command?: unknown };
    if (parsedJson?.kind === "diagram_generation") {
      return { kind: "not_a_command" };
    }
    if (parsedJson?.kind === "command" && parsedJson.command) {
      const validated = canvasCommandSchema.safeParse(parsedJson.command);
      if (validated.success) {
        return { kind: "command", command: validated.data };
      }
    }
    return { kind: "not_a_command" };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { kind: "error", message: "Command planning cancelled." };
    }
    return { kind: "not_a_command" };
  }
}
