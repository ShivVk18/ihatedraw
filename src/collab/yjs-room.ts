"use client";

import * as Y from "yjs";
import { IndexeddbPersistence } from "y-indexeddb";
import { HocuspocusProvider } from "@hocuspocus/provider";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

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
  token?: string | null;
  userName: string;
  userColor?: string;
  onRemoteElements: (elements: ExcalidrawElement[]) => void;
  onPeersChange: (peers: AwarenessPeer[]) => void;
  onConnectionChange?: (status: "connected" | "connecting" | "disconnected") => void;
}

const PEER_COLORS = ["#c4532d", "#2f8a86", "#5d7189", "#4f8a5b", "#94566f", "#c28a1e"];

export function pickPeerColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return PEER_COLORS[Math.abs(hash) % PEER_COLORS.length];
}

export class YjsCollabRoom {
  readonly doc: Y.Doc;
  readonly elementsMap: Y.Map<ExcalidrawElement>;
  readonly undoManager: Y.UndoManager;
  private readonly idb: IndexeddbPersistence | null;
  private readonly provider: HocuspocusProvider;
  private applyingRemote = false;

  constructor(private readonly opts: CollabRoomOptions) {
    this.doc = new Y.Doc();
    this.elementsMap = this.doc.getMap<ExcalidrawElement>("elements");
    this.undoManager = new Y.UndoManager(this.elementsMap, {
      trackedOrigins: new Set(["local-canvas"]),
    });
    this.idb =
      typeof indexedDB !== "undefined"
        ? new IndexeddbPersistence(`sketchai_yjs_${opts.drawingId}`, this.doc)
        : null;

    this.provider = new HocuspocusProvider({
      url: opts.wsUrl,
      name: `drawing:${opts.drawingId}`,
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
          color: user.color ?? "#5d7189",
          cursor: user.cursor ?? null,
          aiCursor: user.aiCursor ?? null,
        });
      });
      opts.onPeersChange(peers);
    });
  }

  syncLocalElements(elements: readonly ExcalidrawElement[]): void {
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
    this.undoManager.destroy();
    this.provider.destroy();
    void this.idb?.destroy();
    this.doc.destroy();
  }
}
