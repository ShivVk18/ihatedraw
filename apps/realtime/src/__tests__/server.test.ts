/**
 * Starts the real server on port 1240 (Agent C's port) and connects two Yjs
 * clients: an editor's change reaches a viewer, a viewer's change is ignored,
 * and a bad token is refused. No database rows are needed for the token path.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { SignJWT } from "jose";
import * as Y from "yjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PORT = 1240;
const SECRET = "server-test-secret";
let child: ChildProcess;

async function token(bid: string, role: string) {
  return new SignJWT({ bid, role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(`u_${role.toLowerCase()}_device_0001`)
    .setAudience("sketchdoc-realtime")
    .setExpirationTime("5m")
    .sign(new TextEncoder().encode(SECRET));
}

function connect(name: string, tok: string | (() => Promise<string>)) {
  const doc = new Y.Doc();
  let failed = false;
  const provider = new HocuspocusProvider({
    url: `ws://127.0.0.1:${PORT}`,
    name,
    document: doc,
    token: tok,
    onAuthenticationFailed: () => {
      failed = true;
    },
  });
  const synced = new Promise<void>((resolve) => provider.on("synced", () => resolve()));
  return { doc, provider, synced, failed: () => failed };
}

const until = async (cond: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
};

beforeAll(async () => {
  child = spawn("pnpm", ["exec", "tsx", "src/server.ts"], {
    cwd: fileURLToPath(new URL("../..", import.meta.url)),
    env: { ...process.env, PORT: String(PORT), REALTIME_JWT_SECRET: SECRET, DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://unused@localhost/unused_test" },
    stdio: "pipe",
  });
  const end = Date.now() + 15000;
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (res.ok) break;
    } catch {
      // not up yet
    }
    if (Date.now() > end) throw new Error("realtime server did not start");
    await new Promise((r) => setTimeout(r, 200));
  }
});

afterAll(() => {
  child?.kill();
});

describe("realtime server", () => {
  it("serves /health", async () => {
    const res = await fetch(`http://127.0.0.1:${PORT}/health`);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("syncs editor changes to a viewer and ignores the viewer's writes", async () => {
    const editor = connect("board:rt1", () => token("rt1", "EDITOR"));
    const viewer = connect("board:rt1", await token("rt1", "VIEWER"));
    await Promise.all([editor.synced, viewer.synced]);

    editor.doc.getMap("elements").set("a", { id: "a", type: "rectangle" });
    await until(() => viewer.doc.getMap("elements").has("a"));

    viewer.doc.getMap("elements").set("v", { id: "v", type: "ellipse" });
    await new Promise((r) => setTimeout(r, 500));
    expect(editor.doc.getMap("elements").has("v")).toBe(false);

    editor.provider.destroy();
    viewer.provider.destroy();
  });

  it("refuses a token for another board", async () => {
    const bad = connect("board:rt2", await token("other", "EDITOR"));
    await until(bad.failed);
    bad.provider.destroy();
  });
});
