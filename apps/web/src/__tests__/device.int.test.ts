import { describe, expect, it } from "vitest";
import { db } from "@outpost/db";
import * as me from "@/app/api/me/route";
import { DEVICE_COOKIE, LEGACY_DEVICE_COOKIE, verifyDeviceCookieValue } from "@/lib/auth/device";
import { call, jsonOf } from "@/test/api";

const setCookies = (res: Response) => res.headers.getSetCookie();
const cookieValue = (header: string) => decodeURIComponent(header.split(";")[0].split("=").slice(1).join("="));

describe("device identity", () => {
  it("issues a signed outpost_uid cookie and a user row on first visit", async () => {
    const res = await call(me.GET);
    expect(res.status).toBe(200);
    const [set] = setCookies(res);
    expect(set).toMatch(new RegExp(`^${DEVICE_COOKIE}=`));
    expect(set).toContain("HttpOnly");
    const userId = verifyDeviceCookieValue(cookieValue(set));
    expect(userId).toBeTruthy();
    expect((await jsonOf<{ user: { id: string } }>(res)).user.id).toBe(userId);
    expect(await db.user.count({ where: { id: userId! } })).toBe(1);
  });

  it("upgrades a legacy sketchai_uid cookie to the same user and expires it", async () => {
    const legacyId = "u_legacy0000000000000000000000001";
    await db.user.create({ data: { id: legacyId, name: "Me", workspaceName: "Old workspace" } });
    await db.drawing.create({ data: { title: "Old board", ownerId: legacyId, sceneData: { elements: [], appState: {} } } });

    const res = await call(me.GET, { cookie: `${LEGACY_DEVICE_COOKIE}=${legacyId}` });
    expect((await jsonOf<{ user: { id: string } }>(res)).user.id).toBe(legacyId);
    const cookies = setCookies(res);
    expect(verifyDeviceCookieValue(cookieValue(cookies.find((c) => c.startsWith(`${DEVICE_COOKIE}=`))!))).toBe(legacyId);
    expect(cookies.find((c) => c.startsWith(`${LEGACY_DEVICE_COOKIE}=`))).toContain("Max-Age=0");
    expect(await db.drawing.count({ where: { ownerId: legacyId } })).toBe(1);
  });

  it("treats a tampered cookie as a new device", async () => {
    const res = await call(me.GET, { cookie: `${DEVICE_COOKIE}=u_attacker00000000000000.forged` });
    const body = await jsonOf<{ user: { id: string } }>(res);
    expect(body.user.id).not.toBe("u_attacker00000000000000");
    expect(setCookies(res)).toHaveLength(1);
  });

  it("does not re-set the cookie for a known device", async () => {
    const first = await call(me.GET);
    const cookie = setCookies(first)[0].split(";")[0];
    const second = await call(me.GET, { cookie });
    expect(setCookies(second)).toHaveLength(0);
  });
});
