import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { authenticate, isReadOnly, originAllowed, type LegacyLookup } from "../auth";

const secret = new TextEncoder().encode("test-secret");

async function token(claims: { bid: string; role: string; sub?: string }, opts: { exp?: number; key?: Uint8Array; aud?: string } = {}) {
  return new SignJWT({ bid: claims.bid, role: claims.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.sub ?? "u_device_000000001")
    .setAudience(opts.aud ?? "sketchdoc-realtime")
    .setExpirationTime(opts.exp ?? Math.floor(Date.now() / 1000) + 600)
    .sign(opts.key ?? secret);
}

describe("authenticate", () => {
  it("accepts a valid token for its board", async () => {
    const ctx = await authenticate("board:b1", await token({ bid: "b1", role: "EDITOR" }), { secret });
    expect(ctx).toEqual({ userId: "u_device_000000001", boardId: "b1", role: "EDITOR" });
  });

  it("accepts the token on the legacy document name too", async () => {
    const ctx = await authenticate("drawing:b1", await token({ bid: "b1", role: "OWNER" }), { secret });
    expect(ctx.role).toBe("OWNER");
  });

  it.each([
    ["another board", "board:b2", { bid: "b1", role: "EDITOR" }, {}],
    ["an expired token", "board:b1", { bid: "b1", role: "EDITOR" }, { exp: Math.floor(Date.now() / 1000) - 10 }],
    ["a wrong key", "board:b1", { bid: "b1", role: "EDITOR" }, { key: new TextEncoder().encode("nope") }],
    ["a wrong audience", "board:b1", { bid: "b1", role: "EDITOR" }, { aud: "other" }],
    ["an unknown role", "board:b1", { bid: "b1", role: "ADMIN" }, {}],
  ])("rejects %s", async (_label, doc, claims, opts) => {
    await expect(authenticate(doc, await token(claims, opts), { secret })).rejects.toThrow();
  });

  it("rejects unknown document names", async () => {
    await expect(authenticate("other:b1", await token({ bid: "b1", role: "EDITOR" }), { secret })).rejects.toThrow(/Unknown document/);
  });

  describe("legacy share-token path", () => {
    const lookup: LegacyLookup = async (id) =>
      id === "b1" ? { visibility: "SHARED", shareToken: "tok", shareRole: "VIEWER", deletedAt: null } : null;

    it("accepts drawing:<id> with the raw share token, with the link role", async () => {
      expect(await authenticate("drawing:b1", "tok", { secret, legacyLookup: lookup })).toEqual({ userId: null, boardId: "b1", role: "VIEWER" });
    });
    it("rejects a wrong token and the board: name", async () => {
      await expect(authenticate("drawing:b1", "bad", { secret, legacyLookup: lookup })).rejects.toThrow();
      await expect(authenticate("board:b1", "tok", { secret, legacyLookup: lookup })).rejects.toThrow();
    });
  });
});

describe("helpers", () => {
  it("makes viewers and commenters read-only", () => {
    expect(isReadOnly("VIEWER")).toBe(true);
    expect(isReadOnly("COMMENTER")).toBe(true);
    expect(isReadOnly("EDITOR")).toBe(false);
  });
  it("checks origins", () => {
    expect(originAllowed("https://a.vercel.app", "")).toBe(true);
    expect(originAllowed("https://a.vercel.app", "https://sketchdoc.vercel.app,*.vercel.app")).toBe(true);
    expect(originAllowed("https://evil.com", "https://sketchdoc.vercel.app")).toBe(false);
    expect(originAllowed(undefined, "https://sketchdoc.vercel.app")).toBe(false);
  });
});
