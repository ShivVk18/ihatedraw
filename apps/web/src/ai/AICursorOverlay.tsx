"use client";

import { useEffect, useRef, useState } from "react";
import { AgentPill } from "@sketchdoc/ui/components/agent-pill";
import type { AICursorState } from "@sketchdoc/ai/construction-controller";

export interface AICursorOverlayProps {
  cursor: AICursorState;
  viewport: { scrollX: number; scrollY: number; zoom: number };
}

interface TrailPoint {
  x: number;
  y: number;
}

export function AICursorOverlay({ cursor, viewport }: AICursorOverlayProps) {
  const [trail, setTrail] = useState<TrailPoint[]>([]);
  const lastSampleAt = useRef(0);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (!cursor.visible) {
        setTrail([]);
        return;
      }
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (now - lastSampleAt.current < 45) return;
      lastSampleAt.current = now;
      setTrail((prev) => [{ x: cursor.x, y: cursor.y }, ...prev].slice(0, 4));
    });
    return () => cancelAnimationFrame(id);
  }, [cursor.visible, cursor.x, cursor.y]);

  if (!cursor.visible) return null;

  const screenX = (cursor.x + viewport.scrollX) * viewport.zoom;
  const screenY = (cursor.y + viewport.scrollY) * viewport.zoom;

  return (
    <div
      aria-hidden
      data-testid="ai-cursor-overlay"
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
    >
      {/* Subtle pointer trail */}
      {trail.slice(1).map((pt, idx) => {
        const tx = (pt.x + viewport.scrollX) * viewport.zoom;
        const ty = (pt.y + viewport.scrollY) * viewport.zoom;
        const opacity = Math.max(0.08, 0.28 - idx * 0.08);
        const size = Math.max(4, 7 - idx * 1.2);
        return (
          <div
            key={idx}
            style={{
              transform: `translate3d(${tx}px, ${ty}px, 0)`,
              width: size,
              height: size,
              opacity,
            }}
            className="absolute top-0 left-0 -translate-x-1/2 -translate-y-1/2 rounded-full bg-agent ring-1 ring-ink/40 will-change-transform"
          />
        );
      })}

      <div
        style={{
          transform: `translate3d(${screenX}px, ${screenY}px, 0)`,
        }}
        className="absolute top-0 left-0 will-change-transform"
      >
        {/* Agent pointer: ink arrow with a lime edge, then the agent pill. */}
        <svg
          width="18"
          height="18"
          viewBox="0 0 18 18"
          fill="none"
          className="-translate-x-0.5 -translate-y-0.5 drop-shadow-xs"
        >
          <path
            d="M2.5 2L15 7.2L9.4 9.4L7.2 15L2.5 2Z"
            className="fill-ink stroke-agent"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>

        <AgentPill
          className="mt-1 ml-3 shadow-lift animate-agent-in"
          status={cursor.action ? `${cursor.action.toLowerCase()}…` : "drawing…"}
        />
      </div>
    </div>
  );
}
