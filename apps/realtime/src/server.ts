import "./env";
import { Server } from "@hocuspocus/server";
import { db } from "@sketchdoc/db";
import { AuthError, authenticate, isReadOnly, originAllowed, realtimeSecret, type AuthContext } from "./auth";

const PORT = Number(process.env.PORT ?? process.env.COLLAB_PORT ?? 1234);
const secret = realtimeSecret();

/**
 * Hocuspocus (Yjs) server. Auth on connect: a short-lived token minted by the
 * web app for the owner device or a share-link holder (see ./auth.ts). No
 * persistence in Wave 1: the web app's REST scene save is the source of truth.
 */
const server = new Server<AuthContext>({
  port: PORT,
  quiet: true,
  async onUpgrade({ request }) {
    if (!originAllowed(request.headers.origin, process.env.REALTIME_ALLOWED_ORIGINS)) {
      throw new Error("Origin not allowed");
    }
  },
  async onRequest({ request, response }) {
    if (request.url === "/health") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
      throw null; // handled: stop Hocuspocus's default response
    }
  },
  async onAuthenticate(data) {
    try {
      const ctx = await authenticate(data.documentName, data.token, {
        secret,
        legacyLookup: (id) =>
          db.drawing.findUnique({
            where: { id },
            select: { visibility: true, shareToken: true, shareRole: true, deletedAt: true },
          }),
      });
      if (isReadOnly(ctx.role)) data.connectionConfig.readOnly = true;
      return ctx;
    } catch (err) {
      if (err instanceof AuthError) throw err;
      console.error("[realtime] auth error", err);
      throw new AuthError("Not allowed");
    }
  },
});

void server.listen().then(() => {
  console.log(`SketchDoc realtime server listening on ws://localhost:${PORT}`);
});
