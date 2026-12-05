import { test as base, expect, type APIRequestContext, type Page } from "@playwright/test";

export { expect };

/** Every test gets a fresh browser context: a new device cookie, so an empty workspace. */
export const test = base.extend<{ boards: BoardFactory }>({
  boards: async ({ page }, provide) => {
    const created: string[] = [];
    const factory: BoardFactory = {
      create: async (title, elements = []) => {
        const res = await page.request.post("/api/drawings", {
          data: { title, folderId: null, sceneData: { elements, appState: {}, files: {} } },
        });
        expect(res.ok()).toBeTruthy();
        const d = (await res.json()) as { id: string };
        created.push(d.id);
        return d.id;
      },
    };
    await provide(factory);
    for (const id of created) await page.request.post(`/api/drawings/${id}/trash`).catch(() => undefined);
  },
});

test.beforeEach(() => {
  test.skip(Boolean(process.env.E2E_SKIP_REASON), process.env.E2E_SKIP_REASON);
});

export interface BoardFactory {
  create(title: string, elements?: unknown[]): Promise<string>;
}

export type ProfileSeed = {
  displayName?: string | null;
  useCase?: string | null;
  field?: string | null;
  level?: string | null;
  language?: string;
  technicalWords?: boolean;
  onboarded?: boolean;
};

/**
 * Seeds the device user's profile before the app loads. Uses the profile
 * mock's storage today; switches to PATCH /api/me/profile when C's API lands.
 */
export async function seedProfile(page: Page, request: APIRequestContext | null, profile: ProfileSeed) {
  void request;
  await page.addInitScript((p) => {
    const now = new Date().toISOString();
    const stored = {
      displayName: p.displayName ?? null,
      useCase: p.useCase ?? null,
      field: p.field ?? null,
      level: p.level ?? null,
      language: p.language ?? "en",
      liteMode: false,
      technicalWords: p.technicalWords ?? false,
      onboardedAt: p.onboarded === false ? null : now,
    };
    window.localStorage.setItem("outpost:profile-mock", JSON.stringify(stored));
  }, profile);
}

/** A box with a label and a sticky note with text: enough to exercise cards and fonts. */
export function sampleElements() {
  const el = (id: string, type: string, x: number, y: number, w: number, h: number, extra: Record<string, unknown> = {}) => ({
    id, type, x, y, width: w, height: h, angle: 0, strokeColor: "#DADCE2", backgroundColor: "#FFFFFF", fillStyle: "solid",
    strokeWidth: 1, strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: { type: 3 },
    seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false, ...extra,
  });
  return [
    el("r1", "rectangle", 120, 120, 180, 70, { boundElements: [{ id: "t1", type: "text" }] }),
    el("t1", "text", 130, 142, 160, 25, { text: "Light reactions", originalText: "Light reactions", fontSize: 18, fontFamily: 2, textAlign: "center", verticalAlign: "middle", containerId: "r1", strokeColor: "#16181D" }),
    el("s1", "sticky", 380, 110, 160, 140, { backgroundColor: "#FFFBD9", boundElements: [{ id: "t2", type: "text" }] }),
    el("t2", "text", 392, 120, 136, 60, { text: "Needs sunlight and water", originalText: "Needs sunlight and water", fontSize: 16, fontFamily: 1, textAlign: "left", verticalAlign: "top", containerId: "s1", strokeColor: "#16181D" }),
  ];
}

/** Elements shaped like Agent A's `toCanvasElements` output: pill card, label chip, numbered pin, font weights. */
export function diagramElements() {
  const base = sampleElements()[0]!;
  const el = (id: string, type: string, x: number, y: number, w: number, h: number, extra: Record<string, unknown> = {}) => ({
    ...base, id, type, x, y, width: w, height: h, boundElements: null, customData: { createdBy: "agent" }, ...extra,
  });
  const text = (id: string, value: string, x: number, y: number, w: number, h: number, extra: Record<string, unknown> = {}) =>
    el(id, "text", x, y, w, h, { text: value, originalText: value, fontSize: 13, fontFamily: 2, textAlign: "center", verticalAlign: "middle", strokeColor: "#16181D", ...extra });
  return [
    el("p1", "pill", 120, 120, 200, 56, { roundness: { type: 3, value: 28 }, boundElements: [{ id: "p1t", type: "text" }] }),
    text("p1t", "Start", 130, 130, 180, 36, { fontSize: 18, containerId: "p1", customData: { createdBy: "agent", fontWeight: 600 } }),
    text("c1", "if paid", 380, 136, 70, 24, { customData: { createdBy: "agent", fontWeight: 500, chip: true } }),
    el("pin1", "ellipse", 520, 130, 24, 24, { backgroundColor: "#2F5BFF", strokeColor: "#2F5BFF", boundElements: [{ id: "pin1n", type: "text" }], customData: { createdBy: "agent", role: "decoration" } }),
    text("pin1n", "1", 520, 130, 24, 24, { fontSize: 12, strokeColor: "#FFFFFF", containerId: "pin1", customData: { createdBy: "agent", role: "decoration", fontWeight: 700 } }),
  ];
}
