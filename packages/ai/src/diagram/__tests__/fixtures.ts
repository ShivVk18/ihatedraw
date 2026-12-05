import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { AgentContextInput } from "@sketchdoc/core/context";
import type { DiagramKind } from "@sketchdoc/core/diagram";

export const FIXTURE_DIR = join(__dirname, "fixtures");

export interface FixtureExpect {
  prompt: string;
  context: AgentContextInput;
  acceptedKinds: DiagramKind[];
  requiredTerms: string[];
  minNodes: number;
}

export interface Fixture {
  name: string;
  /** What the model returned (hand-written, ADR-020). */
  raw: string;
  expect: FixtureExpect;
}

export function loadFixtures(): Fixture[] {
  return readdirSync(FIXTURE_DIR)
    .filter((f) => f.endsWith(".json") && !f.endsWith(".expect.json"))
    .sort()
    .map((f) => {
      const name = f.replace(/\.json$/, "");
      return {
        name,
        raw: readFileSync(join(FIXTURE_DIR, f), "utf8"),
        expect: JSON.parse(readFileSync(join(FIXTURE_DIR, `${name}.expect.json`), "utf8")) as FixtureExpect,
      };
    });
}
