import { describe, expect, it, vi } from "vitest";
import { DIAGRAM_KINDS } from "@sketchdoc/core/diagram";
import { generateDiagram } from "../generate";
import { DIAGRAM_SYSTEM_PROMPT, buildContextBlock, diagramResponseJsonSchema, toOpenApiSchema } from "../prompt";
import { DiagramGenerationError, createFixtureTransport, createGeminiTransport } from "../transport";
import { loadFixtures } from "./fixtures";

const krebs = loadFixtures().find((f) => f.name === "krebs-cycle")!;

describe("prompt", () => {
  it("lists every kind in the system prompt", () => {
    for (const k of DIAGRAM_KINDS) expect(DIAGRAM_SYSTEM_PROMPT).toContain(`- ${k}:`);
  });

  it("builds a field-aware context block", () => {
    const hi = buildContextBlock({ mode: "study", field: "Biology", level: "school", language: "hi" });
    expect(hi).toContain("mode: study");
    expect(hi).toContain("field: Biology");
    expect(hi).toContain("simple everyday words");
    expect(hi).toContain("Hindi");
    const pro = buildContextBlock({ mode: "tech", level: "professional", language: "en" }, { kind: "er", boardSummary: "3 boxes" });
    expect(pro).toContain("kind: er (the user chose it)");
    expect(pro).toContain("already on the board: 3 boxes");
    expect(pro).toContain("infer it");
  });

  it("narrows kind and roles when the user forces a kind", () => {
    const s = diagramResponseJsonSchema("cycle") as { properties: { kind: { enum: string[] }; nodes: { items: { properties: { role: { enum: string[] } } } } } };
    expect(s.properties.kind.enum).toEqual(["cycle"]);
    expect(s.properties.nodes.items.properties.role.enum).toContain("enzyme");
    expect(JSON.stringify(toOpenApiSchema(diagramResponseJsonSchema()))).toContain('"type":"OBJECT"');
  });
});

describe("generateDiagram", () => {
  it("returns a repaired diagram from the transport", async () => {
    const transport = createFixtureTransport([krebs.raw]);
    const res = await generateDiagram(krebs.expect.prompt, krebs.expect.context, { transport });
    expect(res.diagram.kind).toBe("cycle");
    expect(res.timings.attempts).toBe(1);
    expect(transport.calls[0]!.turns[0]!.text).toContain("<context>");
    expect(transport.calls[0]!.quality).toBe("fast");
  });

  it("retries once with the validation error", async () => {
    const transport = createFixtureTransport(["{oops", krebs.raw]);
    const res = await generateDiagram("Krebs cycle", { mode: "study", level: "college" }, { transport });
    expect(res.timings.attempts).toBe(2);
    expect(transport.calls[1]!.turns.at(-1)!.text).toContain("Invalid JSON");
  });

  it("fails with INVALID_OUTPUT after two bad answers", async () => {
    const transport = createFixtureTransport(["{oops"]);
    await expect(generateDiagram("x", { mode: "study", level: "college" }, { transport })).rejects.toMatchObject({ code: "INVALID_OUTPUT" });
  });

  it("reports aborts", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(
      generateDiagram("x", { mode: "study", level: "college" }, { transport: createFixtureTransport([krebs.raw]), signal: ctrl.signal }),
    ).rejects.toMatchObject({ code: "ABORTED" });
  });
});

describe("Gemini transport", () => {
  const req = { system: "s", turns: [{ role: "user" as const, text: "hi" }], responseJsonSchema: { type: "object" }, quality: "fast" as const, temperature: 0.2 };
  const ok = (text: string) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "thinking", thought: true }, { text }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 7 } }));

  it("sends the key in a header and the JSON schema, and drops thought parts", async () => {
    const fetch = vi.fn(async (...args: [RequestInfo | URL, RequestInit?]) => (args.length ? ok("{}") : ok("{}")));
    const t = createGeminiTransport({ apiKey: "k", model: "gemini-3-flash-preview", fetch: fetch as unknown as typeof globalThis.fetch });
    const res = await t(req);
    expect(res).toEqual({ text: "{}", model: "gemini-3-flash-preview", usage: { inputTokens: 5, outputTokens: 7 } });
    const init = fetch.mock.calls[0]![1]!;
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("k");
    const body = JSON.parse(String(init.body));
    expect(body.generationConfig.responseJsonSchema).toEqual({ type: "object" });
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low" });
  });

  it("adapts when the model rejects thinking or the JSON schema", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("thinkingLevel not supported", { status: 400 }))
      .mockResolvedValueOnce(new Response("Unknown name responseJsonSchema", { status: 400 }))
      .mockResolvedValueOnce(ok("{}"));
    const t = createGeminiTransport({ apiKey: "k", model: "m", fetch: fetch as unknown as typeof globalThis.fetch });
    await t(req);
    const last = JSON.parse(String(fetch.mock.calls[2]![1].body));
    expect(last.generationConfig.thinkingConfig).toBeUndefined();
    expect(last.generationConfig.responseSchema.type).toBe("OBJECT");
  });

  it("drops the schema when Gemini says it has too many states", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("The specified schema produces a constraint that has too many states for serving.", { status: 400 }))
      .mockResolvedValueOnce(ok("{}"));
    const t = createGeminiTransport({ apiKey: "k", model: "m", fetch: fetch as unknown as typeof globalThis.fetch });
    await t(req);
    const last = JSON.parse(String(fetch.mock.calls[1]![1].body));
    expect(last.generationConfig.responseJsonSchema).toBeUndefined();
    expect(last.generationConfig.responseSchema).toBeUndefined();
    expect(last.generationConfig.responseMimeType).toBe("application/json");
  });

  it("puts no array bounds in the response schema (Gemini rejects them as too many states)", () => {
    for (const k of [undefined, ...DIAGRAM_KINDS]) {
      const json = JSON.stringify(diagramResponseJsonSchema(k));
      expect(json).not.toMatch(/minItems|maxItems/);
    }
  });

  it("falls back on 503 and maps errors", async () => {
    const busy = vi.fn().mockResolvedValueOnce(new Response("busy", { status: 503 })).mockResolvedValueOnce(ok("{}"));
    const t = createGeminiTransport({ apiKey: "k", model: "my-model", fetch: busy as unknown as typeof globalThis.fetch });
    expect((await t(req)).model).toBe("gemini-3-flash-preview");
    const denied = createGeminiTransport({ apiKey: "k", model: "m", fetch: (async () => new Response("no", { status: 403 })) as unknown as typeof globalThis.fetch });
    await expect(denied(req)).rejects.toMatchObject({ code: "INVALID_KEY" });
    await expect(createGeminiTransport({ apiKey: " ", model: "m" })(req)).rejects.toBeInstanceOf(DiagramGenerationError);
  });
});

describe("streaming short texts", () => {
  const ask = { system: "s", turns: [{ role: "user" as const, text: "x" }], responseJsonSchema: {}, quality: "fast" as const, temperature: 0, thinking: "minimal" as const };
  const sse = (...pieces: string[]) =>
    new Response(
      new ReadableStream({
        start(c) {
          // Cut in odd places, as a network would.
          const all = new TextEncoder().encode(pieces.map((t) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })}\r\n\r\n`).join(""));
          for (let i = 0; i < all.length; i += 7) c.enqueue(all.slice(i, i + 7));
          c.close();
        },
      }),
    );
  const hang = (init?: RequestInit) => new Promise<Response>((_, no) => init!.signal!.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError"))));
  const make = (fetch: unknown, stallMs?: number) =>
    createGeminiTransport({ apiKey: "k", model: "gemini-3.1-flash-lite", fetch: fetch as typeof globalThis.fetch, ...(stallMs ? { stallMs } : {}) });

  it("reports the text as it grows", async () => {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => sse("नम", "स्ते ", "end"));
    const seen: string[] = [];
    expect((await make(fetch)({ ...ask, onText: (t) => seen.push(t) })).text).toBe("नमस्ते end");
    expect(seen).toEqual(["नम", "नमस्ते ", "नमस्ते end"]);
    expect(fetch.mock.calls[0]![0]).toContain(":streamGenerateContent?alt=sse");
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string).generationConfig.thinkingConfig).toEqual({ thinkingLevel: "minimal" });
  });

  it("moves on from a model that stalls, and says so when all do", async () => {
    const once = vi.fn().mockImplementationOnce((_u: string, init: RequestInit) => hang(init)).mockImplementation(async () => sse("ok"));
    expect(await make(once, 20)({ ...ask, onText: () => {} })).toMatchObject({ text: "ok", model: "gemini-3-flash-preview" });
    await expect(make((_u: string, init: RequestInit) => hang(init), 20)({ ...ask, onText: () => {} })).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("a cancelled request does not try another model", async () => {
    const stop = new AbortController();
    const fetch = vi.fn((_u: string, init: RequestInit) => hang(init));
    const p = make(fetch, 5_000)({ ...ask, onText: () => {}, signal: stop.signal });
    stop.abort();
    await expect(p).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("steps down to low thinking before dropping the setting", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response("thinking level minimal is not supported", { status: 400 })).mockImplementation(async () => sse("ok"));
    await make(fetch)({ ...ask, onText: () => {} });
    expect(JSON.parse(fetch.mock.calls[1]![1].body).generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low" });
  });
});

describe("attachments and format hints", () => {
  it("passes attachments and the format hint to the model", async () => {
    const t = createFixtureTransport([krebs.raw]);
    await generateDiagram("Turn this into flashcards", { mode: "study", level: "college", language: "en" }, {
      transport: t,
      formatHint: "Flashcards: one card per term.",
      attachments: [{ name: "notes.pdf", mimeType: "application/pdf", data: "JVBERi0=" }],
    });
    const req = t.calls[0]!;
    expect(req.attachments).toEqual([{ name: "notes.pdf", mimeType: "application/pdf", data: "JVBERi0=" }]);
    expect(req.turns[0]!.text).toContain("<format>\nFlashcards: one card per term.\n</format>");
    expect(req.turns[0]!.text).toContain("The user attached: notes.pdf");
  });

  it("sends attachments to Gemini as inlineData on the first user turn", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: krebs.raw }] } }] }), { status: 200 }));
    const transport = createGeminiTransport({ apiKey: "k", model: "gemini-3-flash-preview", fetch: fetchMock as unknown as typeof fetch });
    await generateDiagram("Diagram this", { mode: "study", level: "college", language: "en" }, {
      transport,
      attachments: [{ name: "a.png", mimeType: "image/png", data: "iVBORw0=" }],
    });
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string) as {
      contents: Array<{ parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> }>;
    };
    expect(body.contents[0]!.parts[0]).toEqual({ inlineData: { mimeType: "image/png", data: "iVBORw0=" } });
    expect(body.contents[0]!.parts.at(-1)!.text).toContain("Diagram this");
  });
});
