import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { canvasTheme, darkTokens, lightTokens, type TokenName } from "../tokens";

const root = resolve(__dirname, "../../../..");
const css = readFileSync(resolve(__dirname, "../styles/tokens.css"), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf("\n}", start));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{3,8})\s*;/gi)) out[m[1]!] = m[2]!.toLowerCase();
  return out;
}

function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe("design tokens", () => {
  it("tokens.css and tokens.ts agree (light and dark)", () => {
    const light = block(":root");
    const dark = { ...light, ...block(".dark") };
    for (const [name, value] of Object.entries(lightTokens)) expect(light[name], name).toBe(value.toLowerCase());
    for (const [name, value] of Object.entries(darkTokens)) expect(dark[name], name).toBe(value.toLowerCase());
    for (const name of Object.keys(light)) expect(lightTokens, name).toHaveProperty(name);
  });

  it("text tokens pass 4.5:1 on the surfaces they are used on", () => {
    for (const t of [lightTokens, darkTokens] as Record<TokenName, string>[]) {
      for (const fg of ["--ink", "--ink-2", "--ink-3", "--ink-4"] as const) {
        for (const bg of ["--bg-app", "--bg-panel", "--bg-subtle", "--bg-muted", "--canvas-bg"] as const) {
          expect(contrast(t[fg], t[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      expect(contrast("#ffffff", lightTokens["--accent"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t["--agent"], lightTokens["--ink"])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the canvas theme uses token values and Inter Tight", () => {
    expect(canvasTheme.light.text).toBe(lightTokens["--ink"].toUpperCase());
    expect(canvasTheme.light.accent).toBe(lightTokens["--accent"].toUpperCase());
    expect(canvasTheme.light.canvas).toBe(lightTokens["--canvas-bg"].toUpperCase());
    expect(canvasTheme.dark.text).toBe(darkTokens["--ink"].toUpperCase());
    expect(canvasTheme.light.font.sans).toBe(2);
  });

  it("canvasTheme.light equals Agent A's DEFAULT_CANVAS_THEME (snapshot of agent/ai)", () => {
    // TODO(agent/ai merge): replace this literal with DEFAULT_CANVAS_THEME from @outpost/core/canvas-theme.
    const DEFAULT_CANVAS_THEME = {
      canvas: "#F8F8FA",
      text: "#16181D",
      textMuted: "#5B5F69",
      group: { fill: "#F4F5F7", stroke: "#E1E2E7", label: "#3A3D45" },
      connector: "#9AA3BD",
      accent: "#2F5BFF",
      accentSoft: "#EEF1FF",
      skeleton: "#E1E2E7",
      chip: { fill: "#FFFFFF", stroke: "#E1E2E7" },
      tone: {
        ink: { fill: "#FFFFFF", stroke: "#16181D", tag: "#5B5F69", strokeStyle: "solid" },
        neutral: { fill: "#FFFFFF", stroke: "#DADCE2", tag: "#5B5F69", strokeStyle: "solid" },
        accent: { fill: "#EEF1FF", stroke: "#2F5BFF", tag: "#1E3FD0", strokeStyle: "solid" },
        warm: { fill: "#FFF6EC", stroke: "#F6DDBF", tag: "#9A5B12", strokeStyle: "solid" },
        positive: { fill: "#E3F7EA", stroke: "#17663A", tag: "#17663A", strokeStyle: "solid" },
        caution: { fill: "#FFF1DE", stroke: "#9A5B12", tag: "#9A5B12", strokeStyle: "solid" },
        muted: { fill: "#F1F2F5", stroke: "#6B6F79", tag: "#5B5F69", strokeStyle: "dashed" },
        sticky: { fill: "#FFFBD9", stroke: "#E1D9A6", tag: "#5B5F69", strokeStyle: "solid" },
      },
      font: { sans: 2, mono: 3, labelSize: 18, noteSize: 13, roleSize: 11, groupSize: 13, edgeLabelSize: 13, titleSize: 22 },
      radius: { card: 16, group: 16 },
      strokeWidth: 1.5,
    };
    expect(canvasTheme.light).toEqual(DEFAULT_CANVAS_THEME);
  });

});

/* ---------------------------------------------------------------- Guards */

const SCAN = ["packages/ui/src/components", "packages/canvas-kit/src", "apps/web/src"];
const SKIP = [/\/app\/api\//, /\/server\//, /\/generated\//, /__tests__/, /\.test\.tsx?$/, /\.mock\.ts$/];

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe("token guards", () => {
  const all = SCAN.flatMap((d) => files(resolve(root, d))).filter((f) => !SKIP.some((rx) => rx.test(f)));

  it("no hard-coded hex colours outside the token files", () => {
    const offenders = all.flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => /(["'`(=\s])#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?(?:[0-9a-fA-F]{2})?\b/.test(line) && !/url\(#/.test(line))
        .map(({ i }) => `${relative(root, f)}:${i + 1}`),
    );
    expect(offenders).toEqual([]);
  });

  it("no legacy token names and no shadcn hover on the accent", () => {
    const legacy = /\b(bg|text|border|ring|divide|fill|stroke)-(brand(-soft|-ink)?|hairline|surface|sunken|faint|muted-bg|line(-strong)?)\b|--accent-blue|--border-base|\b(hover|focus|data-open|aria-expanded):bg-accent\b(?!-)/;
    const offenders = all.filter((f) => legacy.test(readFileSync(f, "utf8"))).map((f) => relative(root, f));
    expect(offenders).toEqual([]);
  });
});
