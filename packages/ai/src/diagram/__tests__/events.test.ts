import { describe, expect, it, vi } from "vitest";
import { createGenerationEmitter } from "../events";
import { checkGeminiKey } from "../transport";

describe("createGenerationEmitter", () => {
  it("fans events out to every listener until it is removed", () => {
    const em = createGenerationEmitter();
    const a = vi.fn();
    const b = vi.fn();
    const offA = em.on({ onCardStart: a });
    em.on({ onCardStart: b, onDone: b });
    em.emit.onCardStart("c1", { x: 0, y: 0, width: 10, height: 10 }, { index: 1, total: 2 });
    expect(a).toHaveBeenCalledWith("c1", { x: 0, y: 0, width: 10, height: 10 }, { index: 1, total: 2 });
    expect(b).toHaveBeenCalledTimes(1);
    offA();
    em.emit.onCardStart("c2", { x: 0, y: 0, width: 1, height: 1 }, { index: 2, total: 2 });
    em.emit.onDone({ firstCardMs: 10, totalMs: 20, cards: 2 });
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(3);
  });

  it("ignores events a listener does not handle", () => {
    const em = createGenerationEmitter();
    em.on({});
    expect(() => em.emit.onPause()).not.toThrow();
  });
});

describe("checkGeminiKey", () => {
  const respond = (status: number, body = "{}") => vi.fn(async () => new Response(body, { status }));

  it("resolves when Gemini lists models", async () => {
    const f = respond(200);
    await expect(checkGeminiKey("AIza-good", { fetch: f })).resolves.toBeUndefined();
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("pageSize=1");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("AIza-good");
  });

  it("maps a refused key, a quota error and a network failure", async () => {
    await expect(checkGeminiKey("bad", { fetch: respond(400, '{"error":{"message":"API key not valid. API_KEY_INVALID"}}') })).rejects.toMatchObject({ code: "INVALID_KEY" });
    await expect(checkGeminiKey("k", { fetch: respond(429) })).rejects.toMatchObject({ code: "RATE_LIMITED" });
    const offline = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(checkGeminiKey("k", { fetch: offline })).rejects.toMatchObject({ code: "NETWORK" });
  });

  it("rejects an empty key without calling out", async () => {
    const f = respond(200);
    await expect(checkGeminiKey("  ", { fetch: f })).rejects.toMatchObject({ code: "MISSING_KEY" });
    expect(f).not.toHaveBeenCalled();
  });
});
