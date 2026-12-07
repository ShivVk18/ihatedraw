import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGenerationEmitter, DiagramGenerationError } from "@sketchdoc/ai/diagram";
import { DONE_MS, ERROR_FACE_MS, RETURN_MS, WAKING_MS, isPlausibleKey, maskKey, sanitizeKey, useComposer } from "./store";
import { announcement, statusText } from "./pip-mode";

const rect = { x: 0, y: 0, width: 100, height: 60 };
const initial = useComposer.getState();

beforeEach(() => {
  vi.useFakeTimers();
  useComposer.setState(initial, true);
});
afterEach(() => vi.useRealTimers());

describe("key helpers", () => {
  it("masks, trims and format-checks keys", () => {
    expect(maskKey("AIzaSyABCDEF4F2a")).toBe("•••• 4F2a");
    expect(sanitizeKey('  "AIza123"  ')).toBe("AIza123");
    expect(isPlausibleKey("AIza123")).toBe(true);
    expect(isPlausibleKey("   ")).toBe(false);
    expect(isPlausibleKey("AIza 123")).toBe(false);
  });

  it("keeps the key in memory only", () => {
    useComposer.getState().setApiKey(" AIza-secret ");
    expect(useComposer.getState().apiKey).toBe("AIza-secret");
    // No persist middleware: nothing reaches localStorage or IndexedDB.
    expect((useComposer as unknown as { persist?: unknown }).persist).toBeUndefined();
    useComposer.getState().clearKey();
    expect(useComposer.getState().apiKey).toBe("");
  });
});

describe("Pip state machine", () => {
  it("idle → waking → thinking → drawing ⇄ paused → done → returning → idle", () => {
    const em = createGenerationEmitter();
    const off = useComposer.getState().bindRun(em);
    const phase = () => useComposer.getState().phase;

    em.emit.onStart({ replay: false });
    expect(phase()).toBe("waking");
    expect(useComposer.getState().busy).toBe(true);
    vi.advanceTimersByTime(WAKING_MS);
    expect(phase()).toBe("thinking");

    em.emit.onModelResponse({ cards: 3 });
    em.emit.onCardStart("a", rect, { index: 1, total: 3 });
    expect(phase()).toBe("drawing");
    expect(useComposer.getState().card?.id).toBe("a");
    em.emit.onCardDone("a", { index: 1, total: 3 });
    em.emit.onCardStart("b", rect, { index: 2, total: 3 });
    expect(statusText(phase(), useComposer.getState().progress, null)).toBe("Drawing 2 of 3");
    expect(announcement(phase(), useComposer.getState().progress, null)).toBe("Drawing 2 of 3 cards");

    em.emit.onPause();
    expect(phase()).toBe("paused");
    em.emit.onResume();
    expect(phase()).toBe("drawing");

    em.emit.onDone({ firstCardMs: 1200, totalMs: 6800, cards: 3 });
    expect(phase()).toBe("done");
    expect(useComposer.getState().busy).toBe(false);
    vi.advanceTimersByTime(DONE_MS);
    expect(phase()).toBe("returning");
    vi.advanceTimersByTime(RETURN_MS);
    expect(phase()).toBe("idle");
    off();
  });

  it("errors show the real reason, then Pip returns", () => {
    const em = createGenerationEmitter();
    useComposer.getState().bindRun(em);
    em.emit.onStart({ replay: false });
    em.emit.onError(new DiagramGenerationError("RATE_LIMITED", "429"));
    expect(useComposer.getState().phase).toBe("error");
    expect(useComposer.getState().error).toMatch(/Quota reached/);
    vi.advanceTimersByTime(ERROR_FACE_MS + RETURN_MS);
    expect(useComposer.getState().phase).toBe("idle");
    // Typing a new prompt clears the message.
    useComposer.getState().setPrompt("again");
    expect(useComposer.getState().error).toBeNull();
  });

  it("maps a refused key and a network failure", () => {
    const em = createGenerationEmitter();
    useComposer.getState().bindRun(em);
    em.emit.onError(new DiagramGenerationError("INVALID_KEY", "no"));
    expect(useComposer.getState().error).toMatch(/refused your key/);
    em.emit.onError(new TypeError("Failed to fetch"));
    expect(useComposer.getState().error).toMatch(/Couldn't reach Gemini/);
  });

  it("a cancelled run flies back without an error", () => {
    const em = createGenerationEmitter();
    useComposer.getState().bindRun(em);
    em.emit.onStart({ replay: false });
    useComposer.getState().endCancelled([]);
    expect(useComposer.getState().busy).toBe(false);
    expect(useComposer.getState().phase).toBe("returning");
    vi.advanceTimersByTime(RETURN_MS);
    expect(useComposer.getState().phase).toBe("idle");
    expect(useComposer.getState().error).toBeNull();
  });
});
