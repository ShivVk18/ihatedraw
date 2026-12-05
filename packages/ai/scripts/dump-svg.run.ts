/**
 * Writes an SVG of every fixture to packages/ai/.output/ for visual review:
 *   pnpm --filter @sketchdoc/ai dump:svg
 * A plain sketch of the graph (cards, groups, links, decorations), not the canvas renderer.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "vitest";
import { DEFAULT_CANVAS_THEME as T } from "@sketchdoc/core/canvas-theme";
import { checkGraph } from "../src/diagram/check";
import { layoutDiagram } from "../src/diagram/layout";
import { repairDiagram } from "../src/diagram/repair";
import { toneForRole } from "../src/diagram/styles";
import type { DiagramGraph } from "../src/diagram/types";
import { loadFixtures } from "../src/diagram/__tests__/fixtures";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

function svg(g: DiagramGraph): string {
  const pad = 40;
  const b = g.bounds;
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x - pad} ${b.y - pad} ${b.width + pad * 2} ${b.height + pad * 2}" font-family="Inter Tight, sans-serif">`,
    `<rect x="${b.x - pad}" y="${b.y - pad}" width="${b.width + pad * 2}" height="${b.height + pad * 2}" fill="${T.canvas}"/>`,
    `<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="${T.connector}"/></marker></defs>`,
  ];
  for (const gr of g.groups.filter((x) => x.container)) {
    out.push(`<rect x="${gr.x}" y="${gr.y}" width="${gr.width}" height="${gr.height}" rx="16" fill="${T.group.fill}" stroke="${T.group.stroke}"/>`);
    out.push(`<text x="${gr.labelBox.x}" y="${gr.labelBox.y + 16}" font-size="13" font-weight="600" fill="${T.group.label}">${esc(gr.group.label)}</text>`);
  }
  for (const d of g.decorations) {
    if (d.points) out.push(`<polyline points="${d.points.map((p) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="${T.connector}" ${d.dashed ? 'stroke-dasharray="6 4"' : ""} ${d.arrowhead ? 'marker-end="url(#a)"' : ""}/>`);
    else if (d.kind === "text" || d.kind === "chip") out.push(`<text x="${d.box.x}" y="${d.box.y + d.box.height * 0.8}" font-size="${d.fontSize ?? 14}" font-weight="700">${esc(d.text ?? "")}</text>`);
    else out.push(`<rect x="${d.box.x}" y="${d.box.y}" width="${d.box.width}" height="${d.box.height}" rx="${d.kind === "pin" ? d.box.width / 2 : 4}" fill="${d.kind === "frame" ? T.group.fill : T.accentSoft}" stroke="${T.accent}" ${d.dashed ? 'stroke-dasharray="6 4"' : ""}/>${d.text ? `<text x="${d.box.x + 7}" y="${d.box.y + 16}" font-size="12" fill="${T.accent}">${esc(d.text)}</text>` : ""}`);
  }
  for (const e of g.edges) {
    out.push(`<polyline points="${e.points.map((p) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="${T.connector}" stroke-width="1.5" ${e.edge.style === "dashed" ? 'stroke-dasharray="6 4"' : ""} marker-end="url(#a)"/>`);
    if (e.label && e.edge.label) out.push(`<rect x="${e.label.x}" y="${e.label.y}" width="${e.label.width}" height="${e.label.height}" rx="6" fill="#fff"/><text x="${e.label.x + 7}" y="${e.label.y + 16}" font-size="13" fill="${T.textMuted}">${esc(e.edge.label)}</text>`);
  }
  for (const n of g.nodes) {
    const tone = T.tone[toneForRole(n.node.role)];
    out.push(`<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="${n.shape === "pill" ? n.height / 2 : 16}" fill="${tone.fill}" stroke="${tone.stroke}" ${tone.strokeStyle === "dashed" ? 'stroke-dasharray="6 4"' : ""}/>`);
    let y = n.y + 24;
    out.push(`<text x="${n.x + 20}" y="${y}" font-size="11" font-family="JetBrains Mono, monospace" fill="${tone.tag}">${esc(n.text.tag.toUpperCase())}</text>`);
    for (const l of n.text.labelLines) out.push(`<text x="${n.x + 20}" y="${(y += 22)}" font-size="18" font-weight="600">${esc(l)}</text>`);
    for (const l of n.text.noteLines) out.push(`<text x="${n.x + 20}" y="${(y += 17)}" font-size="13" fill="${T.textMuted}">${esc(l)}</text>`);
    for (const l of n.text.fieldLines) out.push(`<text x="${n.x + 20}" y="${(y += 19)}" font-size="13" font-family="JetBrains Mono, monospace">${esc(l)}</text>`);
  }
  out.push("</svg>");
  return out.join("\n");
}

it("dumps every fixture", async () => {
  const dir = join(__dirname, "../.output");
  mkdirSync(dir, { recursive: true });
  for (const fx of loadFixtures()) {
    const g = await layoutDiagram(repairDiagram(fx.raw).diagram);
    writeFileSync(join(dir, `${fx.name}.svg`), svg(g));
    console.log(`${fx.name}: ${g.diagram.kind}, ${Math.round(g.bounds.width)}×${Math.round(g.bounds.height)}, ${checkGraph(g).length} geometry issues`);
  }
});
