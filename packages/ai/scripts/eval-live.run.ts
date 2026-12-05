/**
 * Live eval against Gemini (not in CI; ADR-020: not run in Wave 1).
 *
 *   GEMINI_API_KEY=… [GEMINI_MODEL=gemini-3-flash-preview] [RUNS=3] [RECORD=1] pnpm --filter @sketchdoc/ai eval:live
 *
 * For each cross-field prompt, RUNS times in Fast mode, it measures model,
 * repair and layout time, time to skeleton (model + repair + layout + render)
 * and time to final commit (skeleton + simulated animation at 80 ms/card,
 * 40 ms/edge), and checks the kind, the required terms and the geometry.
 * Targets (ADR-018): skeleton ≤ 6 s and commit ≤ 8 s at p50 for ~10 nodes.
 * RECORD=1 writes each first answer to .output/recorded/<name>.json for review.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import { checkGraph } from "../src/diagram/check";
import { generateDiagram } from "../src/diagram/generate";
import { DIAGRAM_STEP_MS } from "../src/diagram/insert";
import { layoutDiagram } from "../src/diagram/layout";
import { toCanvasElements } from "../src/diagram/render";
import { createGeminiTransport, type ModelTransport } from "../src/diagram/transport";
import { loadFixtures } from "../src/diagram/__tests__/fixtures";

const KEY = process.env.GEMINI_API_KEY ?? "";
const MODEL = process.env.GEMINI_MODEL ?? "gemini-3-flash-preview";
const RUNS = Number(process.env.RUNS ?? 3);

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0);
};

describe.skipIf(!KEY)("live eval", () => {
  it("runs the cross-field set", async () => {
    let lastRaw = "";
    const inner = createGeminiTransport({ apiKey: KEY, model: MODEL });
    const transport: ModelTransport = async (req) => {
      const res = await inner(req);
      lastRaw = res.text;
      return res;
    };
    const rows: string[] = [];
    const skeletonAll: number[] = [];
    const commitAll: number[] = [];
    for (const fx of loadFixtures()) {
      const skel: number[] = [];
      const commit: number[] = [];
      let kindOk = 0;
      let termHits = 0;
      let geometry = 0;
      for (let r = 0; r < RUNS; r++) {
        const t0 = performance.now();
        try {
          const res = await generateDiagram(fx.expect.prompt, fx.expect.context, { transport, quality: "fast" });
          const graph = await layoutDiagram(res.diagram);
          const rendered = toCanvasElements(graph);
          const tSkel = performance.now() - t0;
          const anim = rendered.steps.reduce((s, st) => s + (st.kind === "edge" ? DIAGRAM_STEP_MS / 2 : DIAGRAM_STEP_MS), 0);
          skel.push(tSkel);
          commit.push(tSkel + anim);
          if (fx.expect.acceptedKinds.includes(res.diagram.kind)) kindOk += 1;
          const text = JSON.stringify(res.diagram).toLowerCase();
          termHits += fx.expect.requiredTerms.filter((t) => text.includes(t.toLowerCase())).length / fx.expect.requiredTerms.length;
          geometry += checkGraph(graph).length;
          if (process.env.RECORD && r === 0) {
            const dir = join(__dirname, "../.output/recorded");
            mkdirSync(dir, { recursive: true });
            writeFileSync(join(dir, `${fx.name}.json`), lastRaw);
          }
        } catch (err) {
          rows.push(`${fx.name}: run ${r + 1} failed: ${(err as Error).message}`);
        }
      }
      skeletonAll.push(...skel);
      commitAll.push(...commit);
      rows.push(
        `${fx.name.padEnd(24)} skeleton p50 ${pct(skel, 50)} ms p90 ${pct(skel, 90)} · commit p50 ${pct(commit, 50)} ms · kind ${kindOk}/${RUNS} · terms ${Math.round((termHits / RUNS) * 100)}% · geometry issues ${geometry}`,
      );
    }
    rows.push(`ALL skeleton p50 ${pct(skeletonAll, 50)} ms (target ≤ 6000) · commit p50 ${pct(commitAll, 50)} ms (target ≤ 8000)`);
    console.log(rows.join("\n"));
  });
});
