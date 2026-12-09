"use client";

import type { AwarenessPeer } from "./yjs-room";
import { peerCursorOutline } from "@sketchdoc/ui/tokens";

export interface LiveCursorsProps {
  peers: AwarenessPeer[];
  viewport?: { scrollX: number; scrollY: number; zoom: number };
}

export function LiveCursors({ peers, viewport }: LiveCursorsProps) {
  const withCursor = peers.filter((p) => p.cursor !== null);
  const withAi = peers.filter((p) => p.aiCursor != null);
  if (withCursor.length === 0 && withAi.length === 0) return null;

  const zoom = viewport?.zoom ?? 1;
  const scrollX = viewport?.scrollX ?? 0;
  const scrollY = viewport?.scrollY ?? 0;

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {withCursor.map((peer) => {
        const sx = (peer.cursor!.x + scrollX) * zoom;
        const sy = (peer.cursor!.y + scrollY) * zoom;
        return (
          <div
            key={peer.clientId}
            style={{
              transform: `translate3d(${sx}px, ${sy}px, 0)`,
            }}
            className="absolute top-0 left-0 transition-transform duration-75 ease-out"
          >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="-translate-x-0.5 -translate-y-0.5 drop-shadow-xs">
            <path
              d="M2 2L13 6.5L8 8.5L6 13.5L2 2Z"
              fill={peer.color}
              stroke={peerCursorOutline}
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
          <span
            style={{ backgroundColor: peer.color }}
            className="mt-0.5 ml-2 inline-block rounded-full px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-white shadow-xs"
          >
            {peer.name}
          </span>
        </div>
        );
      })}
      {withAi.map((peer) => {
        const ax = (peer.aiCursor!.x + scrollX) * zoom;
        const ay = (peer.aiCursor!.y + scrollY) * zoom;
        return (
          <div
            key={`${peer.clientId}-ai`}
            style={{
              transform: `translate3d(${ax}px, ${ay}px, 0)`,
            }}
            className="absolute top-0 left-0 transition-transform duration-100 ease-out"
          >
            <span className="inline-flex items-center gap-1 rounded border border-accent/40 bg-panel px-1.5 py-0.5 text-[10px] font-medium text-accent-hover shadow-xs">
              SketchDoc ({peer.name}) · {peer.aiCursor!.action}
            </span>
          </div>
        );
      })}
    </div>
  );
}
