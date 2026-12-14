import { describe, expect, it } from "vitest";
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import { parseExplanation, partialWhy } from "@/features/composer/explain-element";
import {
  blocksToMarkdown,
  docOwner,
  elementFacts,
  markdownToBlocks,
  matchShortcut,
  mergeBack,
  moveBlock,
  moveBlockTo,
  readBlocks,
  readWhy,
  setType,
  splitBlock,
  whyFromBoard,
  withDoc,
  type DocBlock,
} from "./element-doc";
import { deriveSpec, specToMarkdown } from "./spec-doc";

const el = (id: string, type: CanvasElement["type"], o: Partial<CanvasElement> = {}) =>
  ({ id, type, x: 0, y: 0, width: 100, height: 60, version: 1, isDeleted: false, groupIds: [], boundElements: null, ...o }) as CanvasElement;
const label = (of: string, text: string, role?: string) =>
  el(`${of}_${role ?? "t"}`, "text", { containerId: of, text, ...(role ? { customData: { role } } : {}) });
const arrow = (id: string, from: string, to: string) =>
  el(id, "arrow", { startBinding: { elementId: from }, endBinding: { elementId: to } });
const b = (id: string, text: string, type: DocBlock["type"] = "text"): DocBlock => ({ id, type, text });

const board = [
  el("web", "rectangle"), label("web", "Web app"),
  el("api", "rectangle", { customData: { nodeRole: "gateway", createdBy: "agent" } }),
  label("api", "GATEWAY", "tag"), label("api", "API\ngateway", "label"), label("api", "checks every request", "note"),
  el("db", "ellipse"), label("db", "Orders"),
  arrow("a1", "web", "api"), label("a1", "HTTPS", "edgeLabel"),
  arrow("a2", "api", "db"),
];
const get = (id: string) => board.find((e) => e.id === id)!;

describe("stored docs", () => {
  it("round-trips, bumps the version and clears empty values", () => {
    const saved = withDoc(el("x", "rectangle", { customData: { role: "node" } }), { why: "Because ", blocks: [b("1", "hi")] });
    expect(saved.version).toBe(2);
    expect(readWhy(saved)).toBe("Because ");
    expect(readBlocks(saved)).toEqual([b("1", "hi")]);
    expect(withDoc(saved, { why: "  ", blocks: [b("1", "")] }).customData).toEqual({ role: "node" });
  });
  it("drops malformed blocks from other clients", () => {
    const raw = el("x", "rectangle", { customData: { docBlocks: [null, { id: "1", type: "script", text: "x" }, { id: "2", type: "todo", text: 4, checked: "yes" }] } });
    expect(readBlocks(raw)).toEqual([{ id: "2", type: "todo", text: "" }]);
    expect(readBlocks(el("x", "rectangle", { customData: { docBlocks: "nope" } }))).toEqual([]);
  });
});

describe("editing", () => {
  it("splits at the caret and continues lists", () => {
    const r = splitBlock([b("1", "onetwo", "todo")], "1", 3);
    expect(r.blocks.map((x) => [x.type, x.text])).toEqual([["todo", "one"], ["todo", "two"]]);
    expect(r.focus).toEqual({ id: r.blocks[1]!.id, caret: 0 });
  });
  it("ends a list on an empty item", () => {
    expect(splitBlock([b("1", "", "bullet")], "1", 0).blocks).toEqual([b("1", "")]);
  });
  it("backspace drops formatting, then joins, then stops at the top", () => {
    expect(mergeBack([b("1", "a"), b("2", "b", "quote")], "2")!.blocks[1]).toEqual(b("2", "b"));
    expect(mergeBack([b("1", "a"), b("2", "b")], "2")).toEqual({ blocks: [b("1", "ab")], focus: { id: "1", caret: 1 } });
    expect(mergeBack([b("1", "a", "divider"), b("2", "b")], "2")!.blocks).toEqual([b("2", "b")]);
    expect(mergeBack([b("1", "a")], "1")).toBeNull();
  });
  it("a divider gets a line to type on after it", () => {
    expect(setType([b("1", "/div")], "1", "divider", "").blocks.map((x) => x.type)).toEqual(["divider", "text"]);
  });
  it("does not move past the ends", () => {
    const two = [b("1", "a"), b("2", "b")];
    expect(moveBlock(two, "1", -1)).toEqual(two);
    expect(moveBlock(two, "1", 1).map((x) => x.id)).toEqual(["2", "1"]);
  });
  it("drops a block anywhere", () => {
    const three = ["1", "2", "3"].map((id): DocBlock => ({ id, type: "bullet", text: id }));
    const order = (id: string, to: number) => moveBlockTo(three, id, to).map((x) => x.id).join("");
    expect([order("1", 2), order("3", 0), order("1", 1)]).toEqual(["231", "312", "213"]);
    expect(moveBlockTo(three, "2", 1)).toBe(three);
    expect(moveBlockTo(three, "gone", 0)).toBe(three);
  });
  it.each([["# T", "heading"], ["- x", "bullet"], ["[] x", "todo"], ["- [ ] x", "todo"], ["> x", "quote"], ["```", "code"], ["---", "divider"]])("%s", (text, type) => {
    expect(matchShortcut(text)?.type).toBe(type);
  });
  it("leaves ordinary text alone", () => expect(matchShortcut("#tag and -5")).toBeNull());
});

describe("markdown", () => {
  it("survives a round trip", () => {
    const md = "Intro\n\n#### Title\n\n- a\n- b\n- [x] done\n- [ ] open\n\n> said\n\n```\nx = 1\n\ny\n```\n\n---";
    const blocks = markdownToBlocks(md.replace("####", "#"));
    expect(blocks.map((x) => x.type)).toEqual(["text", "heading", "bullet", "bullet", "todo", "todo", "quote", "code", "divider"]);
    expect(blocksToMarkdown(blocks)).toBe(md);
  });
  it("is part of the copied doc", () => {
    const withPage = board.map((e) => (e.id === "web" ? withDoc(e, { why: "Where people order", blocks: [b("1", "Runs on Vercel", "bullet")] }) : e));
    const out = specToMarkdown("Shop", deriveSpec(withPage));
    expect(out).toContain("Where people order");
    expect(out).toContain("- Runs on Vercel");
  });
});

describe("what the board knows", () => {
  it("reads title, role, note and links from a diagram card", () => {
    expect(elementFacts(get("api"), board)).toEqual({
      id: "api", title: "API gateway", typeLabel: "Gateway", note: "checks every request", byAgent: true,
      from: [{ id: "web", title: "Web app", via: "HTTPS" }], to: [{ id: "db", title: "Orders" }],
    });
    expect(whyFromBoard(elementFacts(get("api"), board))).toBe("checks every request. It links Web app to Orders.");
  });
  it("names arrows by what they connect", () => {
    expect(elementFacts(get("a2"), board).title).toBe("API gateway → Orders");
    expect(elementFacts(get("a1"), board).title).toBe("HTTPS");
  });
  it("claims nothing when the board says nothing", () => {
    const lone = el("lone", "star");
    expect(elementFacts(lone, [lone]).title).toBe("Untitled star");
    expect(whyFromBoard(elementFacts(lone, [lone]))).toBe("");
  });
  it("ignores deleted arrows", () => {
    const cut = board.map((e) => (e.id === "a1" ? { ...e, isDeleted: true } : e));
    expect(elementFacts(get("api"), cut).from).toEqual([]);
  });
  it("opens the card for its label, and nothing for drawing aids", () => {
    expect(docOwner(get("web_t"), board)?.id).toBe("web");
    expect(docOwner(el("p", "ellipse", { customData: { role: "decoration" } }), board)).toBeNull();
  });
});

describe("AI answer", () => {
  it("accepts fenced JSON and caps the points", () => {
    expect(parseExplanation('```json\n{"why":" Holds orders ","points":["a","","b","c","d","e"]}\n```')).toEqual({ why: "Holds orders", points: ["a", "b", "c", "d"] });
  });
  it("shows the reason while it is still arriving", () => {
    const full = '{"why": "Keeps \\"hot\\" data \\u2014 close.", "points": ["a"]}';
    const seen = [...full].map((_, i) => partialWhy(full.slice(0, i + 1)));
    expect(seen.at(-1)).toBe('Keeps "hot" data — close.');
    for (const s of seen) expect('Keeps "hot" data — close.'.startsWith(s)).toBe(true);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!.length).toBeGreaterThanOrEqual(seen[i - 1]!.length);
  });
  it.each(["not json", '{"why":""}', "[]"])("rejects %s", (t) => expect(() => parseExplanation(t)).toThrow());
});
