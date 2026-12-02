import { afterEach, describe, expect, it, vi } from "vitest";
import { streamStructuredDiagram } from "@/ai/providers";

type StreamEvent = Parameters<Parameters<typeof streamStructuredDiagram>[1]>[0];

describe("Gemini 503 automatic model fallback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("falls back to another Gemini model when the selected model returns 503", async () => {
    const calledUrls: string[] = [];
    const ssePayload = [
      'data: {"candidates":[{"content":{"parts":[{"text":"{\\"type\\":\\"node_created\\",\\"node\\":{\\"id\\":\\"n1\\",\\"label\\":\\"Client\\",\\"shape\\":\\"rectangle\\"}}\\n{\\"type\\":\\"generation_completed\\",\\"title\\":\\"URL Shortener\\"}\\n"}]}}]}\n\n',
    ].join("");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.includes("gemini-3.1-flash-lite")) {
          return new Response("High demand", { status: 503 });
        }
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(ssePayload));
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        });
      }),
    );

    const events: StreamEvent[] = [];
    await streamStructuredDiagram(
      {
        provider: "gemini",
        apiKey: "test-key",
        model: "gemini-3.1-flash-lite",
        mode: "diagram",
        prompt: "Draw a url shortener",
      },
      (ev) => events.push(ev),
    );

    // Retried primary model once on 503, then automatically fell back to gemini-3-flash-preview
    expect(calledUrls.filter((u) => u.includes("gemini-3.1-flash-lite"))).toHaveLength(2);
    expect(calledUrls.some((u) => u.includes("gemini-3-flash-preview"))).toBe(true);
    expect(events.some((e) => e.type === "node_created")).toBe(true);
    expect(events.some((e) => e.type === "generation_completed")).toBe(true);
  });
});
