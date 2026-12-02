import "dotenv/config";
import { Server } from "@hocuspocus/server";
import { db } from "../src/server/db";

const PORT = Number(process.env.COLLAB_PORT ?? 1234);

/**
 * Standalone Hocuspocus WebSocket server for Yjs CRDT collaboration.
 * Enforces document visibility and invite tokens against PostgreSQL on connect.
 */
const server = new Server({
  port: PORT,
  async onAuthenticate(data) {
    const drawingId = data.documentName.replace(/^drawing:/, "");
    const drawing = await db.drawing.findUnique({
      where: { id: drawingId },
      select: { visibility: true, shareToken: true },
    });

    if (!drawing) {
      throw new Error("Document not found");
    }
    if (drawing.visibility === "PRIVATE") {
      throw new Error("Document is private");
    }
    if (drawing.shareToken && data.token !== drawing.shareToken) {
      throw new Error("Invalid room invite token");
    }

    return { drawingId };
  },
});

void server.listen().then(() => {
  console.log(`SketchAI Hocuspocus collaboration server listening on ws://localhost:${PORT}`);
});
