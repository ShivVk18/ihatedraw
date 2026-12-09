"use client";

import * as Y from "yjs";
import { IndexeddbPersistence } from "y-indexeddb";
import { HocuspocusProvider } from "@hocuspocus/provider";
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import { peerColors } from "@sketchdoc/ui/tokens";

export interface AwarenessPeer {
  clientId: number;
  name: string;
  color: string;
  cursor: { x: number; y: number } | null;
  aiCursor?: { x: number; y: number; action: string } | null;
}

export interface CollabRoomOptions {
  drawingId: string;
  wsUrl: string;
  /**
   * Share token (legacy `drawing:<id>` rooms) or, for `board:<id>` rooms, an
   * async function that fetches a fresh realtime token on every (re)connect.
   */
  token?: string | null | (() => Promise<string>);
  /** Hocuspocus document name. Default `drawing:<id>`; C's server uses `board:<id>`. */
  documentName?: string;
  userName: string;
  userColor?: string;
  onRemoteElements: (elements: CanvasElement[]) => void;
  onPeersChange: (peers: AwarenessPeer[]) => void;
  onConnectionChange?: (status: "connected" | "connecting" | "disconnected") => void;
}

const PEER_COLORS = peerColors;

export function pickPeerColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return PEER_COLORS[Math.abs(hash) % PEER_COLORS.length];
}

/** IndexedDB name for a board's offline Yjs copy (ADR-017). */
export const yjsStoreName = (drawingId: string) => `outpost_yjs_${drawingId}`;
const legacyYjsStoreName = (drawingId: string) => `sketchai_yjs_${drawingId}`;

/**
 * Copies a board's old `sketchai_yjs_<id>` store into the new doc (which
 * persists it under `outpost_yjs_<id>`), then deletes the old store.
 */
export async function migrateLegacyYjsStore(drawingId: string, doc: Y.Doc): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const name = legacyYjsStoreName(drawingId);
  try {
    const dbs = typeof indexedDB.databases === "function" ? await indexedDB.databases() : null;
    if (dbs && !dbs.some((d) => d.name === name)) return;
    const legacyDoc = new Y.Doc();
    const legacy = new IndexeddbPersistence(name, legacyDoc);
    await legacy.whenSynced;
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(legacyDoc), "legacy-store");
    await legacy.clearData();
    legacyDoc.destroy();
  } catch {
    // Best effort: the server copy stays the source of truth.
  }
}

export class YjsCollabRoom {
  readonly doc: Y.Doc;
  readonly elementsMap: Y.Map<CanvasElement>;
  readonly undoManager: Y.UndoManager;
  private readonly idb: IndexeddbPersistence | null;
  private readonly provider: HocuspocusProvider;
  private readonly bc: BroadcastChannel | null = null;
  private applyingRemote = false;

  constructor(private readonly opts: CollabRoomOptions) {
    this.doc = new Y.Doc();
    this.elementsMap = this.doc.getMap<CanvasElement>("elements");
    this.undoManager = new Y.UndoManager(this.elementsMap, {
      trackedOrigins: new Set(["local-canvas"]),
    });
    this.idb = typeof indexedDB !== "undefined" ? new IndexeddbPersistence(yjsStoreName(opts.drawingId), this.doc) : null;
    if (this.idb) void migrateLegacyYjsStore(opts.drawingId, this.doc);

    this.provider = new HocuspocusProvider({
      url: opts.wsUrl,
      name: opts.documentName ?? `drawing:${opts.drawingId}`,
      document: this.doc,
      token: opts.token ?? undefined,
      onStatus: ({ status }) => {
        opts.onConnectionChange?.(status);
      },
    });

    const color = opts.userColor ?? pickPeerColor(opts.userName);
    this.provider.setAwarenessField("user", {
      name: opts.userName,
      color,
      cursor: null,
    });

    this.elementsMap.observe((_event, tx) => {
      if (tx.local) return;
      this.applyingRemote = true;
      try {
        opts.onRemoteElements(Array.from(this.elementsMap.values()));
      } finally {
        this.applyingRemote = false;
      }
    });

    if (typeof BroadcastChannel !== "undefined") {
      this.bc = new BroadcastChannel(`sketchdoc_yjs_${opts.drawingId}`);
      this.bc.onmessage = (ev: MessageEvent<Uint8Array>) => {
        if (ev.data instanceof Uint8Array) {
          Y.applyUpdate(this.doc, ev.data, "broadcast-remote");
        }
      };
      this.doc.on("update", (update: Uint8Array, origin: unknown) => {
        if (origin === "local-canvas" && this.bc) {
          this.bc.postMessage(update);
        }
      });
    }

    this.provider.awareness?.on("change", () => {
      const states = this.provider.awareness?.getStates();
      if (!states) return;
      const peers: AwarenessPeer[] = [];
      states.forEach((state, clientId) => {
        if (clientId === this.doc.clientID) return;
        const user = state.user as
          | {
              name?: string;
              color?: string;
              cursor?: { x: number; y: number } | null;
              aiCursor?: { x: number; y: number; action: string } | null;
            }
          | undefined;
        if (!user?.name) return;
        peers.push({
          clientId,
          name: user.name,
          color: user.color ?? peerColors[2],
          cursor: user.cursor ?? null,
          aiCursor: user.aiCursor ?? null,
        });
      });
      opts.onPeersChange(peers);
    });
  }

  syncLocalElements(elements: readonly CanvasElement[]): void {
    if (this.applyingRemote) return;
    this.doc.transact(() => {
      const seen = new Set<string>();
      for (const el of elements) {
        seen.add(el.id);
        const existing = this.elementsMap.get(el.id);
        if (!existing || existing.version !== el.version || existing.isDeleted !== el.isDeleted) {
          this.elementsMap.set(el.id, el);
        }
      }
      for (const key of this.elementsMap.keys()) {
        if (!seen.has(key)) this.elementsMap.delete(key);
      }
    }, "local-canvas");
  }

  updateCursor(cursor: { x: number; y: number } | null): void {
    const current = (this.provider.awareness?.getLocalState()?.user as Record<string, unknown> | undefined) ?? {};
    this.provider.setAwarenessField("user", {
      ...current,
      cursor,
    });
  }

  updateAiPresence(aiCursor: { x: number; y: number; action: string } | null): void {
    const current = (this.provider.awareness?.getLocalState()?.user as Record<string, unknown> | undefined) ?? {};
    this.provider.setAwarenessField("user", {
      ...current,
      aiCursor,
    });
  }

  undo(): boolean {
    if (!this.undoManager.canUndo()) return false;
    this.undoManager.undo();
    this.opts.onRemoteElements(Array.from(this.elementsMap.values()));
    return true;
  }

  redo(): boolean {
    if (!this.undoManager.canRedo()) return false;
    this.undoManager.redo();
    this.opts.onRemoteElements(Array.from(this.elementsMap.values()));
    return true;
  }

  destroy(): void {
    this.bc?.close();
    this.undoManager.destroy();
    this.provider.destroy();
    void this.idb?.destroy();
    this.doc.destroy();
  }
}
