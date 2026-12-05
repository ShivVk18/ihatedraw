import { describe, expect, it } from "vitest";
import { BOARD_MODES, LABEL_KEYS, labelsFor } from "../labels";

const JARGON = /\b(spec|node|nodes|edge|edges|ops|tickets?|PR|BYOK)\b/i;
const KEYS = LABEL_KEYS();

describe("labels", () => {
  it("no jargon in any non-tech mode", () => {
    for (const mode of BOARD_MODES.filter((m) => m !== "tech")) {
      const l = labelsFor(mode);
      expect(l.technical).toBe(false);
      for (const key of KEYS) expect(l.t(key, { name: "Asha", title: "X", when: "now" }), `${mode} ${key}`).not.toMatch(JARGON);
      for (const a of l.docActions) expect(a.label, `${mode} action`).not.toMatch(JARGON);
    }
  });

  it("tech words in tech mode or when switched on", () => {
    expect(labelsFor("tech").t("doc.name")).toBe("Spec");
    expect(labelsFor("team", { technical: true }).t("doc.name")).toBe("Spec");
    expect(labelsFor("tech").docActions.map((a) => a.label)).toEqual(["Create tickets", "Copy PR description"]);
  });

  it("Notes vs Doc by mode (ADR-018)", () => {
    for (const m of ["study", "teaching", "research", "personal"] as const) expect(labelsFor(m).t("view.doc")).toBe("Notes");
    for (const m of ["team", "business", "design"] as const) expect(labelsFor(m).t("view.doc")).toBe("Doc");
  });

  it("team says Send to tasks / Copy summary", () => {
    expect(labelsFor("team").docActions.map((a) => a.label)).toEqual(["Send to tasks", "Copy summary"]);
  });

  it("headlines and counts", () => {
    expect(labelsFor("study").t("dashboard.headlineNoName")).toBe("What are you learning today?");
    expect(labelsFor("personal").t("dashboard.headline", { name: "Asha" })).toBe("What are we working on, Asha?");
    expect(labelsFor("personal").count("card", 1)).toBe("1 box");
    expect(labelsFor("personal").count("card", 6)).toBe("6 boxes");
    expect(labelsFor("tech").count("connector", 2)).toBe("2 edges");
  });
});
