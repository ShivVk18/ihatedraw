import { describe, expect, it } from "vitest";
import * as me from "@/app/api/me/route";
import * as profile from "@/app/api/me/profile/route";
import * as drawings from "@/app/api/drawings/route";
import * as drawing from "@/app/api/drawings/[drawingId]/route";
import { call, jsonOf, newDevice } from "@/test/api";

describe("profile and board mode", () => {
  it("returns the default profile, then saves a partial update", async () => {
    const device = await newDevice();
    const initial = await jsonOf<{ profile: Record<string, unknown> }>(await call(me.GET, { device }));
    expect(initial.profile).toEqual({
      displayName: null, useCase: null, field: null, level: null, language: "en",
      liteMode: false, technicalWords: false, onboardedAt: null,
    });

    const res = await call(profile.PATCH, {
      device, method: "PATCH",
      json: { displayName: " Asha ", useCase: "study", field: "Biology", level: "college", language: "hi", liteMode: true, onboarded: true },
    });
    expect(res.status).toBe(200);
    const saved = await jsonOf<Record<string, unknown>>(res);
    expect(saved).toMatchObject({ displayName: "Asha", useCase: "study", field: "Biology", level: "college", language: "hi", liteMode: true });
    expect(typeof saved.onboardedAt).toBe("string");

    const after = await jsonOf<{ profile: { displayName: string } }>(await call(me.GET, { device }));
    expect(after.profile.displayName).toBe("Asha");
  });

  it.each([
    [{}],
    [{ useCase: "astrology" }],
    [{ level: "phd" }],
    [{ language: "fr" }],
    [{ field: "x".repeat(61) }],
  ])("rejects %j", async (body) => {
    const device = await newDevice();
    expect((await call(profile.PATCH, { device, method: "PATCH", json: body })).status).toBe(400);
  });

  it("defaults a new board's mode from the use case and lets the owner change it", async () => {
    const device = await newDevice();
    await call(profile.PATCH, { device, method: "PATCH", json: { useCase: "business" } });
    const created = await jsonOf<{ id: string; mode: string; language: string }>(
      await call(drawings.POST, { device, json: { title: "Bakery plan", folderId: null } }),
    );
    expect(created).toMatchObject({ mode: "business", language: "en" });

    const explicit = await jsonOf<{ mode: string; field: string }>(
      await call(drawings.POST, { device, json: { title: "Cells", folderId: null, mode: "study", field: "Biology" } }),
    );
    expect(explicit).toMatchObject({ mode: "study", field: "Biology" });

    const patched = await call(drawing.PATCH, {
      device, method: "PATCH", params: { drawingId: created.id }, json: { mode: "team", language: "hi-Latn" },
    });
    expect(await jsonOf(patched)).toMatchObject({ mode: "team", language: "hi-Latn" });
    expect((await call(drawing.PATCH, { device, method: "PATCH", params: { drawingId: created.id }, json: { mode: "nope" } })).status).toBe(400);
  });
});
